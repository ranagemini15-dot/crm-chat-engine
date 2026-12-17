import { Injectable } from '@nestjs/common';
import type { CtaAction, CtaFallbackMode } from '@crm/shared';
import { RedisService } from '../redis/redis.service';

export interface TransformedBaileysMessage {
  text: string;
  linkPreview: boolean;
  poll?: {
    name: string;
    selectableCount: number;
    values: string[];
  };
  replyMapping: Record<string, string>;
}

@Injectable()
export class CtaFallbackTransformer {
  constructor(private readonly redisService: RedisService) {}

  transform(params: {
    text: string;
    ctas?: CtaAction[];
    mode?: CtaFallbackMode;
    shortlinkBaseUrl: string;
    broadcastLogId?: string;
  }): TransformedBaileysMessage {
    const ctas = params.ctas ?? [];
    const mode: CtaFallbackMode = params.mode ?? 'NUMBERED_TEXT';
    const lines: string[] = [];
    if (params.text.trim().length > 0) {
      lines.push(params.text.trim());
    }

    let linkPreview = false;
    const replyMapping: Record<string, string> = {};
    const quickReplyLabels: string[] = [];
    const numberedLines: string[] = [];
    let quickReplyIndex = 1;

    for (const cta of ctas) {
      if (cta.type === 'cta_url' && cta.url) {
        const targetUrl = params.broadcastLogId
          ? `${params.shortlinkBaseUrl.replace(/\/$/, '')}/c/${params.broadcastLogId}?a=${encodeURIComponent(cta.id)}`
          : cta.url;
        lines.push(`🔗 *${cta.label}:* ${targetUrl}`);
        linkPreview = true;
      } else if (cta.type === 'cta_copy' && cta.copyCode) {
        lines.push(`🏷️ *${cta.label}:* \`${cta.copyCode}\``);
      } else if (cta.type === 'cta_call' && cta.phoneNumber) {
        const cleanPhone = cta.phoneNumber.replace(/[^0-9]/g, '');
        lines.push(`📞 *${cta.label}:* https://wa.me/${cleanPhone}`);
      } else if (cta.type === 'quick_reply') {
        if (mode === 'POLL') {
          quickReplyLabels.push(cta.label);
          replyMapping[cta.label] = cta.id;
        } else {
          const numKey = String(quickReplyIndex++);
          numberedLines.push(`${numKey}. ${cta.label}`);
          replyMapping[numKey] = cta.id;
        }
      }
    }

    let poll: TransformedBaileysMessage['poll'];
    if (mode === 'POLL' && quickReplyLabels.length > 0) {
      poll = {
        name: lines.length > 0 ? lines.join('\n') : 'Pilih salah satu opsi:',
        selectableCount: 1,
        values: quickReplyLabels,
      };
    } else if (numberedLines.length > 0) {
      lines.push('');
      lines.push('Balas dengan angka pilihan:');
      lines.push(...numberedLines);
    }

    return {
      text: lines.join('\n'),
      linkPreview,
      poll,
      replyMapping,
    };
  }

  async saveFallbackMap(
    tenantId: string,
    phone: string,
    mapping: Record<string, string>,
  ): Promise<void> {
    if (Object.keys(mapping).length === 0) {
      return;
    }
    const key = `cta_fallback_map:${tenantId}:${phone}`;
    await this.redisService.client.set(key, JSON.stringify(mapping), 'EX', 86400);
  }
}
