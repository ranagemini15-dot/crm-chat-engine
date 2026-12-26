import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { EngineType } from '@crm/shared';

export interface EvolutionInstanceInfo {
  instanceName: string;
  connectionStatus: string;
}

export interface EvolutionSendResult {
  messageId?: string;
  raw: Record<string, unknown>;
}

@Injectable()
export class EvolutionApiClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(EvolutionApiClient.name);
    this.baseUrl = this.configService
      .get<string>('EVOLUTION_BASE_URL', 'http://localhost:8080')
      .replace(/\/$/, '');
    this.apiKey = this.configService.get<string>('EVOLUTION_API_KEY', '');
  }

  async createInstance(params: {
    instanceName: string;
    engineType: EngineType;
    webhookUrl?: string;
    cloudCredentials?: { token?: string; numberId?: string; businessId?: string };
  }): Promise<Record<string, unknown>> {
    const integration =
      params.engineType === EngineType.WHATSAPP_CLOUD ? 'WHATSAPP-BUSINESS' : 'WHATSAPP-BAILEYS';

    return this.request<Record<string, unknown>>(
      '/instance/create',
      'POST',
      {
        instanceName: params.instanceName,
        integration,
        qrcode: false,
        token: params.cloudCredentials?.token || this.apiKey || undefined,
        number: params.cloudCredentials?.numberId,
        businessId: params.cloudCredentials?.businessId,
        webhook: params.webhookUrl
          ? {
              url: params.webhookUrl,
              byEvents: false,
              base64: false,
              events: [
                'MESSAGES_UPSERT',
                'MESSAGES_UPDATE',
                'SEND_MESSAGE',
                'CONNECTION_UPDATE',
                'QRCODE_UPDATED',
              ],
            }
          : undefined,
      },
      30000,
    );
  }

  async fetchInstances(): Promise<EvolutionInstanceInfo[]> {
    const data = await this.request<Array<Record<string, unknown>>>('/instance/fetchInstances', 'GET');
    if (!Array.isArray(data)) {
      return [];
    }
    return data.map((item) => {
      const inst = (item.instance as Record<string, unknown> | undefined) ?? item;
      const name = String(inst.instanceName ?? inst.name ?? '');
      const status = String(inst.connectionStatus ?? inst.state ?? inst.status ?? 'close');
      return { instanceName: name, connectionStatus: status };
    });
  }

  async getQrCode(instanceName: string): Promise<{ base64?: string; code?: string; pairingCode?: string }> {
    return this.request(`/instance/connect/${encodeURIComponent(instanceName)}`, 'GET', undefined, 30000);
  }

  async setWebhook(instanceName: string, webhookUrl: string): Promise<Record<string, unknown>> {
    return this.request(`/webhook/set/${encodeURIComponent(instanceName)}`, 'POST', {
      webhook: {
        enabled: true,
        url: webhookUrl,
        webhookByEvents: false,
        events: [
          'MESSAGES_UPSERT',
          'MESSAGES_UPDATE',
          'SEND_MESSAGE',
          'CONNECTION_UPDATE',
          'QRCODE_UPDATED',
        ],
      },
    });
  }

  async sendText(
    instanceName: string,
    phone: string,
    text: string,
    options?: { linkPreview?: boolean },
  ): Promise<EvolutionSendResult> {
    const raw = await this.request<Record<string, unknown>>(
      `/message/sendText/${encodeURIComponent(instanceName)}`,
      'POST',
      {
        number: phone,
        text,
        linkPreview: options?.linkPreview ?? false,
      },
    );
    return this.extractSendResult(raw);
  }

  async sendMedia(
    instanceName: string,
    phone: string,
    media: {
      mediatype: 'image' | 'video' | 'audio' | 'document';
      media: string;
      mimetype: string;
      caption?: string;
      fileName?: string;
    },
  ): Promise<EvolutionSendResult> {
    const raw = await this.request<Record<string, unknown>>(
      `/message/sendMedia/${encodeURIComponent(instanceName)}`,
      'POST',
      {
        number: phone,
        mediatype: media.mediatype,
        mimetype: media.mimetype,
        caption: media.caption,
        media: media.media,
        fileName: media.fileName,
      },
    );
    return this.extractSendResult(raw);
  }

  async sendPoll(
    instanceName: string,
    phone: string,
    poll: { name: string; selectableCount: number; values: string[] },
  ): Promise<EvolutionSendResult> {
    const raw = await this.request<Record<string, unknown>>(
      `/message/sendPoll/${encodeURIComponent(instanceName)}`,
      'POST',
      {
        number: phone,
        name: poll.name,
        selectableCount: poll.selectableCount,
        values: poll.values,
      },
    );
    return this.extractSendResult(raw);
  }

  async sendButtons(
    instanceName: string,
    phone: string,
    payload: {
      title: string;
      description: string;
      footer?: string;
      buttons: Array<Record<string, unknown>>;
    },
  ): Promise<EvolutionSendResult> {
    const raw = await this.request<Record<string, unknown>>(
      `/message/sendButtons/${encodeURIComponent(instanceName)}`,
      'POST',
      {
        number: phone,
        title: payload.title,
        description: payload.description,
        footer: payload.footer,
        buttons: payload.buttons,
      },
    );
    return this.extractSendResult(raw);
  }

  async sendTemplate(
    instanceName: string,
    phone: string,
    template: {
      name: string;
      language: string;
      components?: Array<Record<string, unknown>>;
    },
  ): Promise<EvolutionSendResult> {
    const raw = await this.request<Record<string, unknown>>(
      `/message/sendTemplate/${encodeURIComponent(instanceName)}`,
      'POST',
      {
        number: phone,
        name: template.name,
        language: template.language,
        components: template.components ?? [],
      },
    );
    return this.extractSendResult(raw);
  }

  async sendNativeFlow(
    instanceName: string,
    phone: string,
    flow: {
      metaFlowId: string;
      headerText: string;
      bodyText: string;
      ctaText: string;
      flowToken?: string;
      flowActionPayload?: Record<string, unknown>;
    },
  ): Promise<EvolutionSendResult> {
    const raw = await this.request<Record<string, unknown>>(
      `/message/sendButtons/${encodeURIComponent(instanceName)}`,
      'POST',
      {
        number: phone,
        title: flow.headerText,
        description: flow.bodyText,
        buttons: [
          {
            type: 'flow',
            displayText: flow.ctaText,
            flowId: flow.metaFlowId,
            flowAction: 'navigate',
            ...(flow.flowToken ? { flowToken: flow.flowToken } : {}),
            ...(flow.flowActionPayload ? { flowActionPayload: flow.flowActionPayload } : {}),
          },
        ],
      },
    );
    return this.extractSendResult(raw);
  }

  private extractSendResult(raw: Record<string, unknown>): EvolutionSendResult {
    const key = raw.key as Record<string, unknown> | undefined;
    const messageId = typeof key?.id === 'string' ? key.id : undefined;
    return { messageId, raw };
  }

  async sendPresence(
    instanceName: string,
    phone: string,
    options?: {
      presence?: 'composing' | 'recording' | 'paused' | 'unavailable';
      delayMs?: number;
    },
  ): Promise<void> {
    const delay = Math.min(Math.max(Math.round(options?.delayMs ?? 1200), 300), 10000);
    const presence = options?.presence ?? 'composing';
    try {
      await this.request<Record<string, unknown>>(
        `/chat/sendPresence/${encodeURIComponent(instanceName)}`,
        'POST',
        {
          number: phone,
          delay,
          presence,
        },
      );
    } catch (err) {
      this.logger.warn(
        {
          instanceName,
          presence,
          error: err instanceof Error ? err.message : 'Unknown error',
        },
        'Evolution API sendPresence skipped (non-fatal)',
      );
    }
  }

  async sendList(
    instanceName: string,
    phone: string,
    payload: {
      title: string;
      description: string;
      buttonText: string;
      footerText?: string;
      sections: Array<{
        title: string;
        rows: Array<{ title: string; description?: string; rowId: string }>;
      }>;
    },
  ): Promise<EvolutionSendResult> {
    const raw = await this.request<Record<string, unknown>>(
      `/message/sendList/${encodeURIComponent(instanceName)}`,
      'POST',
      {
        number: phone,
        title: payload.title,
        description: payload.description,
        buttonText: payload.buttonText,
        footerText: payload.footerText ?? '',
        sections: payload.sections,
      },
    );
    return this.extractSendResult(raw);
  }
  async fetchContacts(
    instanceName: string,
  ): Promise<Array<{ id?: string; remoteJid?: string; pushName?: string }>> {
    try {
      const res = await this.request<
        Array<{ id?: string; remoteJid?: string; pushName?: string }>
      >(`/chat/findContacts/${encodeURIComponent(instanceName)}`, 'POST', {});
      return Array.isArray(res) ? res : [];
    } catch {
      return [];
    }
  }

  async checkWhatsAppNumbers(
    instanceName: string,
    numbers: string[],
  ): Promise<Array<{ exists: boolean; jid?: string; number: string }>> {
    if (numbers.length === 0) return [];
    try {
      const res = await this.request<
        Array<{ exists?: boolean; jid?: string; number?: string }>
      >(`/chat/whatsappNumbers/${encodeURIComponent(instanceName)}`, 'POST', {
        numbers,
      });
      if (!Array.isArray(res)) return [];
      return res.map((r) => ({
        exists: Boolean(r.exists),
        jid: r.jid,
        number: String(r.number || ''),
      }));
    } catch {
      return [];
    }
  }

  async logoutInstance(instanceName: string): Promise<void> {
    try {
      await this.request<Record<string, unknown>>(
        `/instance/logout/${encodeURIComponent(instanceName)}`,
        'DELETE',
      );
    } catch {
      // Non-fatal if already disconnected
    }
  }

  async deleteInstance(instanceName: string): Promise<void> {
    try {
      await this.request<Record<string, unknown>>(
        `/instance/delete/${encodeURIComponent(instanceName)}`,
        'DELETE',
      );
    } catch (err) {
      this.logger.warn(
        {
          instanceName,
          error: err instanceof Error ? err.message : 'Unknown error',
        },
        'Evolution API deleteInstance skipped or failed',
      );
    }
  }

  async restartInstance(instanceName: string): Promise<Record<string, unknown>> {
    try {
      return await this.request<Record<string, unknown>>(
        `/instance/restart/${encodeURIComponent(instanceName)}`,
        'POST',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('(404)') || msg.includes('(405)')) {
        return this.request<Record<string, unknown>>(
          `/instance/restart/${encodeURIComponent(instanceName)}`,
          'PUT',
        );
      }
      throw err;
    }
  }

  async getConnectionState(
    instanceName: string,
  ): Promise<{ state: string; raw: Record<string, unknown> }> {
    const raw = await this.request<Record<string, unknown>>(
      `/instance/connectionState/${encodeURIComponent(instanceName)}`,
      'GET',
    );
    const inst = raw.instance as Record<string, unknown> | undefined;
    const state = String(inst?.state ?? raw.state ?? inst?.status ?? raw.status ?? 'close');
    return { state, raw };
  }

  private async request<T>(
    path: string,
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    body?: unknown,
    timeoutMs = 15000,
  ): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          apikey: this.apiKey,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const text = await response.text();
      let parsed: unknown = {};
      if (text) {
        try {
          parsed = JSON.parse(text) as unknown;
        } catch {
          if (!response.ok) {
            this.logger.error({ path, status: response.status, body: text }, 'Evolution API non-JSON error');
            throw new Error(`Evolution API ${method} ${path} failed (${response.status}): ${text}`);
          }
          parsed = { rawText: text };
        }
      }

      if (!response.ok) {
        this.logger.error({ path, status: response.status, body: text }, 'Evolution API error');
        throw new Error(`Evolution API ${method} ${path} failed (${response.status}): ${text}`);
      }

      return parsed as T;
    } finally {
      clearTimeout(timeout);
    }
  }
}
