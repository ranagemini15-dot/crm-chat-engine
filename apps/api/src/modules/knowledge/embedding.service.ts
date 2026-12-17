import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class EmbeddingService {
  constructor(private readonly configService: ConfigService) {}

  async generateEmbedding(text: string, overrideApiKey?: string): Promise<number[]> {
    const apiKey = overrideApiKey || this.configService.get<string>('GEMINI_API_KEY', '');

    if (apiKey) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'models/text-embedding-004',
          content: { parts: [{ text }] },
        }),
      });

      if (res.ok) {
        const json = (await res.json()) as { embedding?: { values?: number[] } };
        if (json.embedding?.values && json.embedding.values.length === 768) {
          return json.embedding.values;
        }
      }
    }

    // Deterministic 768-dim fallback embedding for offline/test environments without GEMINI_API_KEY
    return this.deterministicFallbackEmbedding(text);
  }

  private deterministicFallbackEmbedding(text: string): number[] {
    const vec = new Array<number>(768).fill(0);
    const tokens = text
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    for (const token of tokens) {
      let hash = 2166136261;
      for (let i = 0; i < token.length; i++) {
        hash ^= token.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
      }
      const idx = Math.abs(hash) % 768;
      vec[idx] += 1;
    }

    const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0)) || 1;
    return vec.map((v) => Number((v / norm).toFixed(6)));
  }
}
