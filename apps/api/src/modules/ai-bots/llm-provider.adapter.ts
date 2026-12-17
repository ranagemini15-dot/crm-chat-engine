import { ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { eq } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';
import { tenants } from '../../database/schema';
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
  ) {}

  async generate(params: {
    tenantId: string;
    modelName: string;
    systemPrompt: string;
    userMessage: string;
    contextChunks?: string[];
    tools?: LlmToolDefinition[];
    apiKeyOverride?: string;
  }): Promise<LlmGenerateResult> {
    await this.assertTokenQuota(params.tenantId);

    const apiKey = params.apiKeyOverride || this.configService.get<string>('GEMINI_API_KEY', '');
    const contextBlock =
      params.contextChunks && params.contextChunks.length > 0
        ? `\n\nReferensi Pengetahuan:\n${params.contextChunks.map((c, i) => `[${i + 1}] ${c}`).join('\n')}`
        : '';

    if (apiKey) {
      const model = params.modelName || 'gemini-2.5-flash';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const body: Record<string, unknown> = {
        systemInstruction: {
          parts: [{ text: `${params.systemPrompt}${contextBlock}` }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: params.userMessage }],
          },
        ],
      };

      if (params.tools && params.tools.length > 0) {
        body.tools = [{ functionDeclarations: params.tools }];
      }

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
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
      }
    }

    // Deterministic offline/test fallback when GEMINI_API_KEY is not configured
    const promptTokens = Math.max(10, Math.ceil((params.systemPrompt.length + params.userMessage.length) / 4));
    const replyText =
      params.contextChunks && params.contextChunks.length > 0
        ? `Berdasarkan informasi kami: ${params.contextChunks[0].slice(0, 220)}`
        : 'Terima kasih telah menghubungi kami. Ada yang bisa kami bantu lebih lanjut?';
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

  async assertTokenQuota(tenantId: string): Promise<void> {
    const [tenant] = await this.databaseService.db
      .select({ quotas: tenants.quotas, isActive: tenants.isActive })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);

    if (!tenant || !tenant.isActive) {
      throw new ForbiddenException('Tenant tidak aktif atau tidak ditemukan.');
    }

    const limit = tenant.quotas.monthlyAiTokens;
    if (limit === undefined) {
      return;
    }

    const monthKey = new Date().toISOString().slice(0, 7);
    const currentStr = await this.redisService.client.get(`ai_tokens:${tenantId}:${monthKey}`);
    const current = currentStr ? Number(currentStr) : 0;

    if (current >= limit) {
      throw new ForbiddenException(
        `Kuota token AI bulanan (${limit}) telah habis. Silakan upgrade paket Anda.`,
      );
    }
  }

  private async recordTokenUsage(tenantId: string, tokens: number): Promise<void> {
    const monthKey = new Date().toISOString().slice(0, 7);
    const key = `ai_tokens:${tenantId}:${monthKey}`;
    await this.redisService.client.incrby(key, tokens);
    await this.redisService.client.expire(key, 60 * 60 * 24 * 35);
  }
}
