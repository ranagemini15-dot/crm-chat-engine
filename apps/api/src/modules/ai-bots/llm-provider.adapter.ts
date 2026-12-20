import { ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { eq } from 'drizzle-orm';
import { CryptoService } from '../../common/crypto.service';
import { DatabaseService } from '../../database/database.service';
import { tenants } from '../../database/schema';
import { extractTextFromFile } from '../knowledge/text-chunker.util';
import { RedisService } from '../redis/redis.service';

export interface LlmToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LlmToolCall {
  name: string;
  args: Record<string, unknown>;
}

export interface LlmGenerateResult {
  text: string;
  toolCalls: LlmToolCall[];
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

@Injectable()
export class LlmProviderAdapter {
  constructor(
    private readonly configService: ConfigService,
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly cryptoService: CryptoService,
  ) {}

  private async resolveTenantApiKey(
    tenantId: string,
    apiKeyOverride?: string,
  ): Promise<string> {
    const tenantKeys = await this.assertTokenQuota(tenantId);

    let tenantApiKey = '';
    const activeItem = tenantKeys.aiApiKeys.find((k) => k.isActive);
    const encryptedToUse = activeItem?.encryptedKey || tenantKeys.encryptedAiApiKey;
    if (encryptedToUse) {
      try {
        tenantApiKey = this.cryptoService.decrypt(encryptedToUse);
      } catch {
        tenantApiKey = '';
      }
    }

    return (
      apiKeyOverride ||
      tenantApiKey ||
      this.configService.get<string>('GEMINI_API_KEY', '')
    );
  }

  async extractStructuredTextFromPdf(
    tenantId: string,
    title: string,
    buffer: Buffer,
  ): Promise<string> {
    const apiKey = await this.resolveTenantApiKey(tenantId);
    if (!apiKey || buffer.length === 0 || buffer.length > 20 * 1024 * 1024) {
      return '';
    }

    const prompt = [
      `Baca dan ekstrak SELURUH isi dokumen/katalog PDF berjudul "${title}" secara visual dan lengkap dari halaman 1 sampai halaman terakhir dalam Bahasa Indonesia.`,
      'Wajib tuliskan secara terstruktur untuk setiap halaman/produk:',
      '- Nama produk lengkap, kategori, dan tahun/edisi katalog jika tertera',
      '- Semua varian/ukuran (misal A4, A5, A6, B5, B6) dan jenis cover (HC/SC)',
      '- Harga persis yang tertera pada gambar/badge (misal Rp 89.000, Rp 95.000)',
      '- Spesifikasi & keunggulan utama produk',
      'Jangan mengarang data di luar PDF. Jika ada banyak produk, buat daftar lengkap per produk agar AI Bot Sales dapat menjawab pertanyaan harga & detail produk dengan akurat.',
    ].join('\n');

    const modelsToTry = ['gemini-2.5-flash', 'gemini-3.5-flash-lite'];
    for (const model of modelsToTry) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  { text: prompt },
                  {
                    inlineData: {
                      mimeType: 'application/pdf',
                      data: buffer.toString('base64'),
                    },
                  },
                ],
              },
            ],
          }),
          signal: AbortSignal.timeout(45000),
        });

        if (res.ok) {
          const json = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
            usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
          };
          const text = (json.candidates?.[0]?.content?.parts ?? [])
            .map((p) => p.text ?? '')
            .filter(Boolean)
            .join('\n')
            .trim();
          const tokens =
            (json.usageMetadata?.promptTokenCount ?? 100) +
            (json.usageMetadata?.candidatesTokenCount ?? 100);
          await this.recordTokenUsage(tenantId, tokens);
          if (text) return text;
        }
      } catch {
        // Try next model or fallback
      }
    }

    return '';
  }

  async analyzeMediaForLibrary(params: {
    tenantId: string;
    title: string;
    mediaType: 'image' | 'document';
    mimeType: string;
    buffer: Buffer;
    originalName: string;
  }): Promise<string> {
    const apiKey = await this.resolveTenantApiKey(params.tenantId);
    const isPdf =
      params.mimeType === 'application/pdf' ||
      params.originalName.toLowerCase().endsWith('.pdf');

    // Native Multimodal PDF extraction (reads visual prices, badges, and text across all pages)
    if (params.mediaType === 'document' && isPdf && apiKey) {
      const multimodalSummary = await this.extractStructuredTextFromPdf(
        params.tenantId,
        params.title,
        params.buffer,
      );
      if (multimodalSummary) {
        return multimodalSummary;
      }
    }

    let extractedDocText = '';
    if (params.mediaType === 'document') {
      try {
        extractedDocText = await extractTextFromFile(
          params.buffer,
          params.mimeType,
          params.originalName,
        );
      } catch {
        extractedDocText = '';
      }
    }

    if (apiKey) {
      const model = 'gemini-3.5-flash-lite';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const parts: Array<Record<string, unknown>> =
        params.mediaType === 'image'
          ? [
              {
                text: `Analisis gambar produk/katalog berjudul "${params.title}" ini secara teliti dalam Bahasa Indonesia. Sebutkan: nama produk, tahun/edisi (jika terlihat), varian/ukuran, warna, harga (jika tertera), dan poin-poin penting agar bot sales bisa menyimpulkan dan menjawab pertanyaan pelanggan secara akurat.`,
              },
              {
                inlineData: {
                  mimeType: params.mimeType,
                  data: params.buffer.toString('base64'),
                },
              },
            ]
          : [
              {
                text: `Ringkas isi katalog/dokumen berjudul "${params.title}" ini dalam Bahasa Indonesia secara padat namun informatif (sebutkan tahun/edisi katalog jika ada, daftar produk utama, kategori, varian, dan harga jika tertera) agar bot sales bisa menyimpulkan dan menjawab pertanyaan pelanggan dengan akurat:\n\n${extractedDocText.slice(0, 12000)}`,
              },
            ];

      if (params.mediaType === 'image' || extractedDocText.trim().length > 0) {
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents: [{ role: 'user', parts }] }),
            signal: AbortSignal.timeout(20000),
          });
          if (res.ok) {
            const json = (await res.json()) as {
              candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
              usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
            };
            const text = (json.candidates?.[0]?.content?.parts ?? [])
              .map((p) => p.text ?? '')
              .filter(Boolean)
              .join('\n')
              .trim();
            const tokens =
              (json.usageMetadata?.promptTokenCount ?? 50) +
              (json.usageMetadata?.candidatesTokenCount ?? 50);
            await this.recordTokenUsage(params.tenantId, tokens);
            if (text) return text;
          }
        } catch {
          // Fall back to extracted text below
        }
      }
    }

    if (extractedDocText.trim()) {
      return extractedDocText.replace(/\s+/g, ' ').trim().slice(0, 800);
    }
    return `File ${params.mediaType === 'image' ? 'gambar' : 'dokumen'} "${params.title}" (${params.originalName}) siap dikirim ke pelanggan.`;
  }

  async generate(params: {
    tenantId: string;
    modelName: string;
    systemPrompt: string;
    userMessage: string;
    contextChunks?: string[];
    chatHistory?: Array<{ role: 'user' | 'model'; text: string }>;
    fewShotExamples?: string[];
    tools?: LlmToolDefinition[];
    apiKeyOverride?: string;
  }): Promise<LlmGenerateResult> {
    const apiKey = await this.resolveTenantApiKey(params.tenantId, params.apiKeyOverride);
    const contextBlock =
      params.contextChunks && params.contextChunks.length > 0
        ? `\n\nReferensi Pengetahuan:\n${params.contextChunks.map((c, i) => `[${i + 1}] ${c}`).join('\n')}`
        : '';
    const examplesBlock =
      params.fewShotExamples && params.fewShotExamples.length > 0
        ? `\n\nContoh Gaya Bahasa Manusia yang Disukai Toko:\n${params.fewShotExamples.join('\n---\n')}`
        : '';

    if (apiKey) {
      const requestedModel = params.modelName || 'gemini-3.5-flash-lite';
      const deprecatedModels = new Set(['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash']);
      const model = deprecatedModels.has(requestedModel) ? 'gemini-3.5-flash-lite' : requestedModel;
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const guardrailInstruction = [
        params.systemPrompt,
        'Aturan Wajib Konteks & Sikap:',
        '1. Jawab HANYA sesuai konteks peran Anda dan data pada Referensi Pengetahuan / Data Katalog Live.',
        '2. Jangan pernah mengarang harga, stok, atau fakta di luar data yang tersedia.',
        '3. Jika pertanyaan pelanggan tidak nyambung, di luar topik, atau terdapat salah ketik (typo), tetaplah sangat ramah, jangan menghakimi, dan bantu klarifikasi atau arahkan kembali pertanyaan pelanggan dengan sopan.',
        '4. Jangan pernah menampilkan nilai Rp 0 atau kode internal seperti Y/N.',
      ].join('\n');

      const contents = [
        ...(params.chatHistory ?? []).map((h) => ({
          role: h.role,
          parts: [{ text: h.text }],
        })),
        {
          role: 'user',
          parts: [{ text: params.userMessage }],
        },
      ];

      const body: Record<string, unknown> = {
        systemInstruction: {
          parts: [
            {
              text: `${guardrailInstruction}${examplesBlock}${contextBlock}`,
            },
          ],
        },
        contents,
      };

      if (params.tools && params.tools.length > 0) {
        body.tools = [{ functionDeclarations: params.tools }];
      }

      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(25000),
        });

        if (res.ok) {
          const json = (await res.json()) as {
            candidates?: Array<{
              content?: {
                parts?: Array<{
                  text?: string;
                  functionCall?: { name: string; args?: Record<string, unknown> };
                }>;
              };
            }>;
            usageMetadata?: {
              promptTokenCount?: number;
              candidatesTokenCount?: number;
              totalTokenCount?: number;
            };
          };

          const parts = json.candidates?.[0]?.content?.parts ?? [];
          const text = parts
            .map((p) => p.text ?? '')
            .filter(Boolean)
            .join('\n')
            .trim();
          const toolCalls: LlmToolCall[] = parts
            .filter((p) => p.functionCall)
            .map((p) => ({
              name: p.functionCall!.name,
              args: p.functionCall!.args ?? {},
            }));

          const promptTokens = json.usageMetadata?.promptTokenCount ?? 50;
          const completionTokens = json.usageMetadata?.candidatesTokenCount ?? 30;
          const totalTokens = promptTokens + completionTokens;

          await this.recordTokenUsage(params.tenantId, totalTokens);
          return { text, toolCalls, promptTokens, completionTokens, totalTokens };
        } else {
          const errBody = await res.text().catch(() => '');
          console.warn(`[LlmProviderAdapter] Gemini API error ${res.status} (model=${model}): ${errBody.slice(0, 300)}`);
        }
      } catch (err) {
        console.warn(
          `[LlmProviderAdapter] Gemini API request failed/timed out (model=${model}): ${err instanceof Error ? err.message : 'unknown'}`,
        );
      }
    }

    // Deterministic offline/test fallback when GEMINI_API_KEY is not configured or request fails
    const promptTokens = Math.max(10, Math.ceil((params.systemPrompt.length + params.userMessage.length) / 4));
    const liveCatalogChunk = params.contextChunks?.find((c) => c.startsWith('Data Katalog Live'));
    const INTERNAL_CHUNK_PREFIXES = [
      'Informasi Kontak Resmi Perusahaan',
      'Alur Order WhatsApp Flow',
      'Memori Konsistensi',
      'Galeri File / Katalog Bot',
      '## ',
    ];
    const safeKnowledgeChunk = params.contextChunks?.find(
      (c) =>
        Boolean(c?.trim()) &&
        !c.startsWith('Data Katalog Live') &&
        !INTERNAL_CHUNK_PREFIXES.some((prefix) => c.trimStart().startsWith(prefix)),
    );
    let replyText: string;

    if (liveCatalogChunk) {
      const cleanList = liveCatalogChunk.replace(/^Data Katalog Live \([^)]+\):\n/, '');
      const lowerMsg = params.userMessage.toLowerCase();
      if (['so', 'kiriman', 'kirim', 'resi', 'status', 'pesanan'].some((k) => lowerMsg.includes(k))) {
        replyText = `Halo kak! Berikut informasi pesanan/pengiriman yang kami temukan:\n\n${cleanList}\n\nJika ada yang ingin ditanyakan lagi, silakan beri tahu kami ya kak.`;
      } else {
        replyText = `Ada kak! Berikut pilihan yang tersedia di tempat kami:\n\n${cleanList}\n\nBoleh kami bantu cek detail atau pemesanannya, kak?`;
      }
    } else if (safeKnowledgeChunk) {
      replyText = `Berikut informasi yang kami temukan ya kak:\n\n${safeKnowledgeChunk.slice(0, 320)}`;
    } else {
      const lowerMsg = params.userMessage.toLowerCase().trim();
      const isSalam = lowerMsg.includes('assalam') || lowerMsg.includes('salam');
      const isAskingHealth = ['sehat', 'kabar', 'gimana'].some((w) => lowerMsg.includes(w));
      const isGreeting = [
        'halo',
        'hallo',
        'hai',
        'hi',
        'selamat pagi',
        'selamat siang',
        'selamat sore',
        'selamat malam',
        'permisi',
      ].some((g) => lowerMsg.includes(g));

      if (isSalam || isGreeting || isAskingHealth) {
        const salamPrefix = isSalam ? 'Waalaikumsalam warahmatullahi wabarakatuh, kak! ' : 'Halo kak! ';
        const healthPart = isAskingHealth ? 'Alhamdulillah sehat, semoga kakak juga selalu sehat dan berkah ya 😊 ' : '';
        replyText = `${salamPrefix}${healthPart}Ada yang bisa saya bantu hari ini, kak?`;
      } else {
        replyText =
          'Mohon maaf kak, saya belum menemukan data yang pas untuk pertanyaan tersebut 🙏 Boleh dibantu perjelas nama produk atau hal yang sedang kakak cari agar saya bisa bantu lebih tepat?';
      }
    }
    const completionTokens = Math.max(10, Math.ceil(replyText.length / 4));
    const totalTokens = promptTokens + completionTokens;

    await this.recordTokenUsage(params.tenantId, totalTokens);
    return {
      text: replyText,
      toolCalls: [],
      promptTokens,
      completionTokens,
      totalTokens,
    };
  }

  async assertTokenQuota(tenantId: string): Promise<{
    encryptedAiApiKey: string | null;
    aiApiKeys: Array<{ id: string; label: string; encryptedKey: string; isActive: boolean }>;
  }> {
    const [tenant] = await this.databaseService.db
      .select({
        quotas: tenants.quotas,
        isActive: tenants.isActive,
        encryptedAiApiKey: tenants.encryptedAiApiKey,
        aiApiKeys: tenants.aiApiKeys,
      })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);

    if (!tenant || !tenant.isActive) {
      throw new ForbiddenException('Tenant tidak aktif atau tidak ditemukan.');
    }

    const limit = tenant.quotas.monthlyAiTokens;
    if (limit !== undefined) {
      const monthKey = new Date().toISOString().slice(0, 7);
      const currentStr = await this.redisService.client.get(`ai_tokens:${tenantId}:${monthKey}`);
      const current = currentStr ? Number(currentStr) : 0;

      if (current >= limit) {
        throw new ForbiddenException(
          `Kuota token AI bulanan (${limit}) telah habis. Silakan upgrade paket Anda.`,
        );
      }
    }
    return {
      encryptedAiApiKey: tenant.encryptedAiApiKey ?? null,
      aiApiKeys: tenant.aiApiKeys ?? [],
    };
  }

  private async recordTokenUsage(tenantId: string, tokens: number): Promise<void> {
    const monthKey = new Date().toISOString().slice(0, 7);
    const key = `ai_tokens:${tenantId}:${monthKey}`;
    await this.redisService.client.incrby(key, tokens);
    await this.redisService.client.expire(key, 60 * 60 * 24 * 35);
  }
}
