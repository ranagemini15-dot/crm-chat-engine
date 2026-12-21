import { randomBytes, timingSafeEqual } from 'crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';
import { ChannelStatus, EngineType } from '@crm/shared';
import { CryptoService } from '../../common/crypto.service';
import { AuditLogService } from '../../database/audit-log.service';
import { DatabaseService } from '../../database/database.service';
import {
  ctwaCapiConfigs,
  omnichannelConnectors,
  waChannels,
} from '../../database/schema';

export const SECRET_CONFIG_KEYS = [
  'botToken',
  'accessToken',
  'appSecret',
  'apiPassword',
  'webhookSecret',
] as const;

export type SecretConfigKey = (typeof SECRET_CONFIG_KEYS)[number];

const ENC_PREFIX = 'enc:';
const DEFAULT_WIDGET_COLOR = '#059669';
const DEFAULT_WIDGET_GREETING = 'Halo Kak! Ada yang bisa kami bantu hari ini?';
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
const TELEGRAM_TOKEN_REGEX = /^\d+:[A-Za-z0-9_-]{20,}$/;
const WHATSAPP_ENGINE_TYPES = [
  EngineType.WHATSAPP_CLOUD,
  EngineType.WHATSAPP_BAILEYS,
] as const;
const ROADMAP_CHANNEL_TYPES = new Set([
  'instagram',
  'messenger',
  'tokopedia',
  'shopee',
  'email',
]);

export interface ActorContext {
  userId?: string | null;
  email?: string | null;
}

export interface SafeConnectorDto {
  id: string;
  channelType: string;
  name: string;
  channelId: string | null;
  publicKey: string | null;
  config: Record<string, unknown>;
  hasWebhookSecret: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface OmnichannelSummaryDto {
  connectors: SafeConnectorDto[];
  counts: {
    whatsappConnected: number;
    whatsappTotal: number;
    webChatActive: number;
    webChatTotal: number;
    telegramActive: number;
    telegramTotal: number;
    metaCapiConfigured: boolean;
    totalActiveChannels: number;
  };
}

export interface TelegramTestResult {
  ok: true;
  botUsername?: string;
  botName?: string;
  webhookSet: boolean;
  webhookUrl?: string | null;
  pendingUpdateCount?: number;
}

const createConnectorSchema = z.object({
  channelType: z.string().min(1),
  name: z.string().trim().min(2, 'Nama saluran minimal 2 karakter.').max(150),
  config: z.record(z.unknown()).default({}),
  isActive: z.boolean().default(true),
});

const updateConnectorSchema = z.object({
  name: z.string().trim().min(2, 'Nama saluran minimal 2 karakter.').max(150).optional(),
  config: z.record(z.unknown()).optional(),
  isActive: z.boolean().optional(),
});

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

export function isValidHexColor(value: string): boolean {
  return HEX_COLOR_REGEX.test(value.trim());
}

export function sanitizeHexColor(
  value: unknown,
  fallback = DEFAULT_WIDGET_COLOR,
): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return isValidHexColor(trimmed) ? trimmed : fallback;
}

export function isMaskedSecret(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.includes('••••')) return true;
  return /^[•*]+$/.test(trimmed);
}

export function normalizeAllowedOrigins(raw: unknown): string[] {
  let parts: string[] = [];
  if (Array.isArray(raw)) {
    parts = raw.map((item) => String(item ?? ''));
  } else if (typeof raw === 'string') {
    parts = raw.split(/[\r\n,]+/);
  } else {
    return [];
  }

  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        continue;
      }
      if (!seen.has(parsed.origin)) {
        seen.add(parsed.origin);
        normalized.push(parsed.origin);
      }
      if (normalized.length >= 20) break;
    } catch {
      // Ignore invalid origin entries
    }
  }

  return normalized;
}

export function encryptSecretValue(
  crypto: CryptoService,
  plaintext: string,
): string {
  if (!plaintext) return '';
  if (plaintext.startsWith(ENC_PREFIX)) return plaintext;
  return `${ENC_PREFIX}${crypto.encrypt(plaintext)}`;
}

export function decryptSecretValue(
  crypto: CryptoService,
  stored: string,
): string {
  if (!stored) return '';
  if (stored.startsWith(ENC_PREFIX)) {
    return crypto.decrypt(stored.slice(ENC_PREFIX.length));
  }
  return stored;
}

export function maskSecretValue(plaintext: string): string {
  if (!plaintext) return '';
  if (plaintext.length <= 8) return '••••••••';
  return `${plaintext.slice(0, 4)}••••${plaintext.slice(-4)}`;
}

function isSecretConfigKey(key: string): key is SecretConfigKey {
  return (SECRET_CONFIG_KEYS as readonly string[]).includes(key);
}

export function encryptConfigSecrets(
  crypto: CryptoService,
  config: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...config };
  for (const key of SECRET_CONFIG_KEYS) {
    const val = result[key];
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed) {
        delete result[key];
      } else {
        result[key] = encryptSecretValue(crypto, trimmed);
      }
    }
  }
  return result;
}

export function maskConfigSecrets(
  crypto: CryptoService,
  config: Record<string, unknown> | null,
): Record<string, unknown> {
  if (!config) return {};
  const copy: Record<string, unknown> = { ...config };
  delete copy.webhookSecret;

  for (const key of SECRET_CONFIG_KEYS) {
    if (key === 'webhookSecret') continue;
    const raw = copy[key];
    if (typeof raw === 'string' && raw.trim()) {
      try {
        const plain = decryptSecretValue(crypto, raw.trim());
        copy[key] = maskSecretValue(plain);
      } catch {
        copy[key] = '••••••••';
      }
    }
  }
  return copy;
}

export function mergeConfigPreservingSecrets(
  crypto: CryptoService,
  existingConfig: Record<string, unknown> | null,
  incomingConfig: Record<string, unknown>,
): Record<string, unknown> {
  const base: Record<string, unknown> = { ...(existingConfig ?? {}) };

  for (const [key, value] of Object.entries(incomingConfig)) {
    if (key === 'webhookSecret') {
      // Never allow client payloads to overwrite server-managed webhookSecret directly
      continue;
    }
    if (isSecretConfigKey(key)) {
      if (value === undefined || value === null) {
        continue;
      }
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!trimmed || isMaskedSecret(trimmed)) {
          continue;
        }
        base[key] = encryptSecretValue(crypto, trimmed);
      }
      continue;
    }
    base[key] = value;
  }

  return base;
}

export function verifyTelegramWebhookSecret(
  crypto: CryptoService,
  config: Record<string, unknown> | null | undefined,
  headerToken: string | undefined,
): boolean {
  const stored = config?.webhookSecret;
  if (typeof stored !== 'string' || !stored.trim()) {
    // Legacy connector without webhookSecret configured yet
    return true;
  }

  if (typeof headerToken !== 'string' || !headerToken.trim()) {
    return false;
  }

  let expectedPlain: string;
  try {
    expectedPlain = decryptSecretValue(crypto, stored.trim());
  } catch {
    return false;
  }

  if (!expectedPlain) {
    return false;
  }

  const a = Buffer.from(expectedPlain, 'utf8');
  const b = Buffer.from(headerToken.trim(), 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export function buildWidgetEmbedScript(params: {
  key: string;
  apiBase: string;
  color: unknown;
  title: string;
  greeting: string;
}): string {
  const safeColor = sanitizeHexColor(params.color, DEFAULT_WIDGET_COLOR);
  const safeTitle = String(params.title || 'Live Chat').slice(0, 120);
  const safeGreeting = String(params.greeting || DEFAULT_WIDGET_GREETING).slice(0, 300);

  return `(function(){
  var KEY=${JSON.stringify(params.key)};
  var API=${JSON.stringify(params.apiBase)};
  var COLOR=${JSON.stringify(safeColor)};
  var TITLE=${JSON.stringify(safeTitle)};
  var GREETING=${JSON.stringify(safeGreeting)};
  var vid=localStorage.getItem("crm_wc_vid");
  if(!vid){vid="v"+Math.random().toString(36).slice(2,10)+Date.now().toString(36).slice(-4);localStorage.setItem("crm_wc_vid",vid);}
  var btn=document.createElement("button");
  btn.type="button";
  btn.setAttribute("aria-label","Buka Live Chat");
  btn.textContent="💬";
  btn.style.cssText="position:fixed;bottom:20px;right:20px;z-index:99999;width:56px;height:56px;border-radius:50%;border:none;background:"+COLOR+";color:#fff;font-size:24px;cursor:pointer;box-shadow:0 8px 24px rgba(15,23,42,0.22);display:flex;align-items:center;justify-content:center;";
  var box=document.createElement("div");
  box.style.cssText="display:none;position:fixed;bottom:88px;right:20px;z-index:99999;width:340px;max-width:92vw;height:460px;background:#fff;border-radius:16px;box-shadow:0 12px 36px rgba(15,23,42,0.18);overflow:hidden;flex-direction:column;font-family:system-ui,-apple-system,sans-serif;border:1px solid #e2e8f0;";
  var header=document.createElement("div");
  header.style.cssText="background:"+COLOR+";color:#fff;padding:14px 16px;font-weight:700;font-size:14px;display:flex;justify-content:space-between;align-items:center;gap:8px;";
  var titleEl=document.createElement("span");
  titleEl.textContent=TITLE;
  titleEl.style.cssText="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";
  var closeEl=document.createElement("button");
  closeEl.type="button";
  closeEl.textContent="×";
  closeEl.setAttribute("aria-label","Tutup Live Chat");
  closeEl.style.cssText="background:transparent;border:none;color:#fff;cursor:pointer;font-size:20px;line-height:1;padding:0 4px;";
  header.appendChild(titleEl);
  header.appendChild(closeEl);
  var msgsEl=document.createElement("div");
  msgsEl.style.cssText="flex:1;overflow-y:auto;padding:12px;background:#f8fafc;display:flex;flex-direction:column;gap:8px;font-size:13px;";
  var form=document.createElement("form");
  form.style.cssText="display:flex;gap:6px;padding:10px;border-top:1px solid #e2e8f0;background:#fff;";
  var inp=document.createElement("input");
  inp.placeholder="Tulis pesan...";
  inp.maxLength=2000;
  inp.style.cssText="flex:1;padding:8px 12px;border:1px solid #cbd5e1;border-radius:10px;font-size:13px;outline:none;color:#0f172a;background:#fff;";
  var sendBtn=document.createElement("button");
  sendBtn.type="submit";
  sendBtn.textContent="Kirim";
  sendBtn.style.cssText="background:"+COLOR+";color:#fff;border:none;border-radius:10px;padding:8px 14px;font-weight:600;font-size:13px;cursor:pointer;";
  form.appendChild(inp);
  form.appendChild(sendBtn);
  box.appendChild(header);
  box.appendChild(msgsEl);
  box.appendChild(form);
  document.body.appendChild(btn);
  document.body.appendChild(box);
  var isOpen=false;
  var sending=false;
  function render(list){
    while(msgsEl.firstChild){msgsEl.removeChild(msgsEl.firstChild);}
    if(!list.length){
      var g=document.createElement("div");
      g.style.cssText="background:#fff;border:1px solid #e2e8f0;padding:10px 12px;border-radius:12px;align-self:flex-start;max-width:82%;color:#1e293b;white-space:pre-wrap;word-break:break-word;";
      g.textContent=GREETING;
      msgsEl.appendChild(g);
    }
    list.forEach(function(m){
      var d=document.createElement("div");
      var isOut=m&&m.direction==="outbound";
      d.style.cssText="padding:9px 12px;border-radius:12px;max-width:82%;white-space:pre-wrap;word-break:break-word;"+(isOut?"background:#fff;border:1px solid #e2e8f0;align-self:flex-start;color:#0f172a;":"background:"+COLOR+";color:#fff;align-self:flex-end;");
      d.textContent=(m&&typeof m.content==="string")?m.content:"";
      msgsEl.appendChild(d);
    });
    msgsEl.scrollTop=msgsEl.scrollHeight;
  }
  function load(){
    if(!isOpen||document.hidden)return;
    fetch(API+"/messages?key="+encodeURIComponent(KEY)+"&visitorId="+encodeURIComponent(vid))
      .then(function(r){return r.ok?r.json():null;})
      .then(function(d){if(Array.isArray(d))render(d);})
      .catch(function(){});
  }
  btn.onclick=function(){
    isOpen=!isOpen;
    box.style.display=isOpen?"flex":"none";
    if(isOpen)load();
  };
  closeEl.onclick=function(){
    isOpen=false;
    box.style.display="none";
  };
  form.onsubmit=function(e){
    e.preventDefault();
    if(sending)return;
    var t=inp.value.trim();
    if(!t)return;
    sending=true;
    inp.value="";
    inp.disabled=true;
    sendBtn.disabled=true;
    fetch(API+"/messages",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({key:KEY,visitorId:vid,text:t})
    })
      .then(function(r){if(!r.ok)throw new Error("send_failed");load();})
      .catch(function(){inp.value=t;})
      .finally(function(){sending=false;inp.disabled=false;sendBtn.disabled=false;inp.focus();});
  };
  document.addEventListener("visibilitychange",function(){if(isOpen&&!document.hidden)load();});
  setInterval(function(){if(isOpen&&!document.hidden)load();},5000);
})();`;
}

function isMissingSchemaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; cause?: { code?: unknown } };
  const code = String(obj.code ?? obj.cause?.code ?? '');
  return code === '42703' || code === '42P01';
}

@Injectable()
export class OmnichannelService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly cryptoService: CryptoService,
    private readonly auditLogService: AuditLogService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(OmnichannelService.name);
  }

  private toSafeDto(row: typeof omnichannelConnectors.$inferSelect): SafeConnectorDto {
    const rawWebhookSecret = row.config?.webhookSecret;
    const hasWebhookSecret =
      typeof rawWebhookSecret === 'string' && rawWebhookSecret.trim().length > 0;
    return {
      id: row.id,
      channelType: row.channelType,
      name: row.name,
      channelId: row.channelId,
      publicKey: row.publicKey,
      config: maskConfigSecrets(this.cryptoService, row.config),
      hasWebhookSecret,
      isActive: row.isActive,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private sanitizeWebChatConfig(
    config: Record<string, unknown>,
    existingConfig?: Record<string, unknown> | null,
  ): Record<string, unknown> {
    const rawGreeting =
      config.greeting !== undefined ? config.greeting : existingConfig?.greeting;
    const greeting =
      typeof rawGreeting === 'string' && rawGreeting.trim()
        ? rawGreeting.trim().slice(0, 300)
        : DEFAULT_WIDGET_GREETING;

    const rawColor =
      config.primaryColor !== undefined
        ? config.primaryColor
        : existingConfig?.primaryColor;
    const primaryColor = sanitizeHexColor(rawColor, DEFAULT_WIDGET_COLOR);

    const rawOrigins =
      config.allowedOrigins !== undefined
        ? config.allowedOrigins
        : existingConfig?.allowedOrigins;
    const allowedOrigins = normalizeAllowedOrigins(rawOrigins);

    return {
      greeting,
      primaryColor,
      allowedOrigins,
    };
  }

  verifyTelegramWebhookSecret(
    config: Record<string, unknown> | null | undefined,
    headerToken: string | undefined,
  ): boolean {
    return verifyTelegramWebhookSecret(this.cryptoService, config, headerToken);
  }

  async list(tenantId: string): Promise<SafeConnectorDto[]> {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const rows = await tx
        .select()
        .from(omnichannelConnectors)
        .where(isNull(omnichannelConnectors.deletedAt))
        .orderBy(desc(omnichannelConnectors.createdAt));

      return rows.map((row) => this.toSafeDto(row));
    });
  }

  async getSummary(tenantId: string): Promise<OmnichannelSummaryDto> {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const connectorRows = await tx
        .select()
        .from(omnichannelConnectors)
        .where(isNull(omnichannelConnectors.deletedAt))
        .orderBy(desc(omnichannelConnectors.createdAt));

      const waRows = await tx
        .select({ status: waChannels.status })
        .from(waChannels)
        .where(
          and(
            isNull(waChannels.deletedAt),
            inArray(waChannels.engineType, [...WHATSAPP_ENGINE_TYPES]),
          ),
        );

      let metaCapiConfigured = false;
      try {
        const [capi] = await tx
          .select({
            isEnabled: ctwaCapiConfigs.isEnabled,
            datasetId: ctwaCapiConfigs.datasetId,
          })
          .from(ctwaCapiConfigs)
          .limit(1);
        metaCapiConfigured = Boolean(capi?.isEnabled && capi?.datasetId?.trim());
      } catch (err) {
        if (!isMissingSchemaError(err)) {
          this.logger.warn(
            { tenantId, error: err instanceof Error ? err.message : 'unknown' },
            'Failed to query Meta CAPI config for omnichannel summary',
          );
        }
      }

      const connectors = connectorRows.map((row) => this.toSafeDto(row));
      const whatsappTotal = waRows.length;
      const whatsappConnected = waRows.filter(
        (r) => r.status === ChannelStatus.CONNECTED,
      ).length;
      const webChatRows = connectors.filter((c) => c.channelType === 'web_chat');
      const webChatTotal = webChatRows.length;
      const webChatActive = webChatRows.filter((c) => c.isActive).length;
      const telegramRows = connectors.filter((c) => c.channelType === 'telegram');
      const telegramTotal = telegramRows.length;
      const telegramActive = telegramRows.filter((c) => c.isActive).length;

      return {
        connectors,
        counts: {
          whatsappConnected,
          whatsappTotal,
          webChatActive,
          webChatTotal,
          telegramActive,
          telegramTotal,
          metaCapiConfigured,
          totalActiveChannels:
            whatsappConnected +
            webChatActive +
            telegramActive +
            (metaCapiConfigured ? 1 : 0),
        },
      };
    });
  }

  async create(
    tenantId: string,
    body: unknown,
    actor: ActorContext,
  ): Promise<SafeConnectorDto> {
    const parsed = createConnectorSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const { channelType, name, config, isActive } = parsed.data;
    if (channelType === 'meta_capi') {
      throw new BadRequestException(
        'Konfigurasi Meta Conversion API (CAPI) dikelola langsung di menu Iklan WA (CTWA).',
      );
    }
    if (ROADMAP_CHANNEL_TYPES.has(channelType)) {
      throw new BadRequestException(
        'Saluran ini sedang dalam tahap pengembangan (Segera Hadir) dan belum dapat diaktifkan.',
      );
    }
    if (channelType !== 'web_chat' && channelType !== 'telegram') {
      throw new BadRequestException('Jenis saluran omnichannel tidak didukung.');
    }

    let preparedConfig: Record<string, unknown>;
    let publicKey: string | null = null;

    if (channelType === 'web_chat') {
      publicKey = `wc_${randomBytes(10).toString('hex')}`;
      preparedConfig = this.sanitizeWebChatConfig(config);
    } else {
      const rawToken = typeof config.botToken === 'string' ? config.botToken.trim() : '';
      if (!rawToken) {
        throw new BadRequestException('Bot Token Telegram wajib diisi.');
      }
      if (!TELEGRAM_TOKEN_REGEX.test(rawToken)) {
        throw new BadRequestException(
          'Format Bot Token Telegram tidak valid. Salin token lengkap dari @BotFather.',
        );
      }
      const webhookSecret = randomBytes(24).toString('hex');
      preparedConfig = encryptConfigSecrets(this.cryptoService, {
        botToken: rawToken,
        webhookSecret,
      });
    }

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const engineType = channelType === 'web_chat' ? 'WEB_CHAT' : 'TELEGRAM';
      const instanceName = `t_${tenantId.slice(0, 8)}_${channelType}_${Date.now().toString(36)}`;
      const numberKey = `nk_${randomBytes(8).toString('hex')}`;

      const [ch] = await tx
        .insert(waChannels)
        .values({
          tenantId,
          name: name.trim(),
          engineType,
          instanceName,
          numberKey,
          status: isActive ? ChannelStatus.CONNECTED : ChannelStatus.DISCONNECTED,
        })
        .returning({ id: waChannels.id });

      const [created] = await tx
        .insert(omnichannelConnectors)
        .values({
          tenantId,
          channelType,
          name: name.trim(),
          channelId: ch?.id ?? null,
          publicKey,
          config: preparedConfig,
          isActive,
        })
        .returning();

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: actor.userId,
        actorEmail: actor.email,
        action: 'omnichannel_connector.created',
        targetType: 'omnichannel_connector',
        targetId: created.id,
        metadata: { name: created.name, channelType: created.channelType, isActive },
      });

      this.logger.info(
        { tenantId, channelId: created.channelId, connectorId: created.id, channelType },
        'Created omnichannel connector',
      );

      return this.toSafeDto(created);
    });
  }

  async update(
    tenantId: string,
    id: string,
    body: unknown,
    actor: ActorContext,
  ): Promise<SafeConnectorDto> {
    if (!isUuid(id)) {
      throw new BadRequestException('ID konektor tidak valid.');
    }

    const parsed = updateConnectorSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(omnichannelConnectors)
        .where(
          and(
            eq(omnichannelConnectors.id, id),
            isNull(omnichannelConnectors.deletedAt),
          ),
        )
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Konektor saluran tidak ditemukan.');
      }

      let nextConfig = existing.config ?? {};
      if (parsed.data.config) {
        if (existing.channelType === 'web_chat') {
          nextConfig = this.sanitizeWebChatConfig(
            parsed.data.config,
            existing.config,
          );
        } else if (existing.channelType === 'telegram') {
          const incomingToken = parsed.data.config.botToken;
          if (
            typeof incomingToken === 'string' &&
            incomingToken.trim() &&
            !isMaskedSecret(incomingToken) &&
            !TELEGRAM_TOKEN_REGEX.test(incomingToken.trim())
          ) {
            throw new BadRequestException(
              'Format Bot Token Telegram tidak valid. Salin token lengkap dari @BotFather.',
            );
          }
          nextConfig = mergeConfigPreservingSecrets(
            this.cryptoService,
            existing.config,
            parsed.data.config,
          );
        } else {
          nextConfig = mergeConfigPreservingSecrets(
            this.cryptoService,
            existing.config,
            parsed.data.config,
          );
        }
      }

      const nextName = parsed.data.name ?? existing.name;
      const nextIsActive = parsed.data.isActive ?? existing.isActive;
      const now = new Date();

      const [updated] = await tx
        .update(omnichannelConnectors)
        .set({
          name: nextName,
          isActive: nextIsActive,
          config: nextConfig,
          updatedAt: now,
        })
        .where(eq(omnichannelConnectors.id, id))
        .returning();

      if (existing.channelId) {
        await tx
          .update(waChannels)
          .set({
            name: nextName,
            status: nextIsActive
              ? ChannelStatus.CONNECTED
              : ChannelStatus.DISCONNECTED,
            updatedAt: now,
          })
          .where(eq(waChannels.id, existing.channelId));
      }

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: actor.userId,
        actorEmail: actor.email,
        action: 'omnichannel_connector.updated',
        targetType: 'omnichannel_connector',
        targetId: id,
        metadata: {
          name: nextName,
          channelType: existing.channelType,
          isActive: nextIsActive,
          toggled:
            parsed.data.isActive !== undefined &&
            parsed.data.isActive !== existing.isActive,
        },
      });

      return this.toSafeDto(updated);
    });
  }

  async rotatePublicKey(
    tenantId: string,
    id: string,
    actor: ActorContext,
  ): Promise<SafeConnectorDto> {
    if (!isUuid(id)) {
      throw new BadRequestException('ID konektor tidak valid.');
    }

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(omnichannelConnectors)
        .where(
          and(
            eq(omnichannelConnectors.id, id),
            isNull(omnichannelConnectors.deletedAt),
          ),
        )
        .limit(1);

      if (!existing || existing.channelType !== 'web_chat') {
        throw new NotFoundException('Konektor Web Chat tidak ditemukan.');
      }

      const nextPublicKey = `wc_${randomBytes(10).toString('hex')}`;
      const [updated] = await tx
        .update(omnichannelConnectors)
        .set({
          publicKey: nextPublicKey,
          updatedAt: new Date(),
        })
        .where(eq(omnichannelConnectors.id, id))
        .returning();

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: actor.userId,
        actorEmail: actor.email,
        action: 'omnichannel_connector.key_rotated',
        targetType: 'omnichannel_connector',
        targetId: id,
        metadata: { name: existing.name, channelType: existing.channelType },
      });

      return this.toSafeDto(updated);
    });
  }

  async testTelegram(
    tenantId: string,
    id: string,
    webhookBaseUrl?: string,
  ): Promise<TelegramTestResult> {
    if (!isUuid(id)) {
      throw new BadRequestException('ID konektor tidak valid.');
    }

    const row = await this.databaseService.runInTenantTransaction(
      tenantId,
      async (tx) => {
        const [found] = await tx
          .select()
          .from(omnichannelConnectors)
          .where(
            and(
              eq(omnichannelConnectors.id, id),
              isNull(omnichannelConnectors.deletedAt),
            ),
          )
          .limit(1);
        return found;
      },
    );

    if (!row || row.channelType !== 'telegram') {
      throw new NotFoundException('Konektor Telegram tidak ditemukan.');
    }

    const storedToken =
      typeof row.config?.botToken === 'string' ? row.config.botToken.trim() : '';
    if (!storedToken) {
      throw new BadRequestException('Bot Token Telegram belum diisi.');
    }

    let botToken: string;
    try {
      botToken = decryptSecretValue(this.cryptoService, storedToken);
    } catch {
      throw new BadRequestException(
        'Bot Token Telegram gagal dibaca. Silakan simpan ulang token Anda.',
      );
    }

    if (!botToken) {
      throw new BadRequestException('Bot Token Telegram belum diisi.');
    }

    let webhookSecret = '';
    const storedSecret =
      typeof row.config?.webhookSecret === 'string'
        ? row.config.webhookSecret.trim()
        : '';
    if (storedSecret) {
      try {
        webhookSecret = decryptSecretValue(this.cryptoService, storedSecret);
      } catch {
        webhookSecret = '';
      }
    }

    if (!webhookSecret) {
      webhookSecret = randomBytes(24).toString('hex');
      const updatedConfig = {
        ...(row.config ?? {}),
        webhookSecret: encryptSecretValue(this.cryptoService, webhookSecret),
      };
      await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
        await tx
          .update(omnichannelConnectors)
          .set({ config: updatedConfig, updatedAt: new Date() })
          .where(eq(omnichannelConnectors.id, id));
      });
    }

    let normalizedBase = '';
    if (webhookBaseUrl?.trim()) {
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(webhookBaseUrl.trim());
      } catch {
        throw new BadRequestException(
          'URL publik tidak valid. Contoh: https://crm.domainanda.com',
        );
      }
      if (parsedUrl.protocol !== 'https:') {
        throw new BadRequestException(
          'Telegram mewajibkan URL Webhook menggunakan HTTPS (contoh: https://crm.domainanda.com).',
        );
      }
      normalizedBase = parsedUrl.toString().replace(/\/$/, '');
    }

    let meJson: {
      ok: boolean;
      result?: { username?: string; first_name?: string };
      description?: string;
    };
    try {
      const meRes = await fetch(`https://api.telegram.org/bot${botToken}/getMe`, {
        signal: AbortSignal.timeout(8000),
      });
      meJson = (await meRes.json()) as typeof meJson;
    } catch {
      throw new BadRequestException(
        'Tidak dapat menghubungi server Telegram saat ini. Coba beberapa saat lagi.',
      );
    }

    if (!meJson.ok) {
      throw new BadRequestException(
        meJson.description || 'Token Telegram tidak valid atau telah dicabut.',
      );
    }

    let webhookSet = false;
    if (normalizedBase) {
      const whUrl = `${normalizedBase}/api/v1/webhooks/telegram/${row.id}`;
      try {
        const whRes = await fetch(
          `https://api.telegram.org/bot${botToken}/setWebhook`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: whUrl,
              secret_token: webhookSecret,
            }),
            signal: AbortSignal.timeout(8000),
          },
        );
        const whJson = (await whRes.json()) as {
          ok: boolean;
          description?: string;
        };
        webhookSet = Boolean(whJson.ok);
        if (!whJson.ok) {
          throw new BadRequestException(
            whJson.description || 'Gagal mendaftarkan webhook Telegram.',
          );
        }
      } catch (err) {
        if (err instanceof BadRequestException) throw err;
        throw new BadRequestException(
          'Gagal mendaftarkan webhook ke server Telegram. Pastikan URL dapat diakses publik.',
        );
      }
    }

    let webhookUrl: string | null = null;
    let pendingUpdateCount: number | undefined;
    try {
      const infoRes = await fetch(
        `https://api.telegram.org/bot${botToken}/getWebhookInfo`,
        { signal: AbortSignal.timeout(5000) },
      );
      const infoJson = (await infoRes.json()) as {
        ok: boolean;
        result?: { url?: string; pending_update_count?: number };
      };
      if (infoJson.ok) {
        webhookUrl = infoJson.result?.url || null;
        pendingUpdateCount = infoJson.result?.pending_update_count;
      }
    } catch {
      // Best-effort only
    }

    return {
      ok: true,
      botUsername: meJson.result?.username,
      botName: meJson.result?.first_name,
      webhookSet,
      webhookUrl,
      pendingUpdateCount,
    };
  }

  async remove(
    tenantId: string,
    id: string,
    actor: ActorContext,
  ): Promise<{ deleted: true }> {
    if (!isUuid(id)) {
      throw new BadRequestException('ID konektor tidak valid.');
    }

    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const now = new Date();
      const [deleted] = await tx
        .update(omnichannelConnectors)
        .set({
          deletedAt: now,
          deletedBy: actor.userId ?? null,
          isActive: false,
          updatedAt: now,
        })
        .where(
          and(
            eq(omnichannelConnectors.id, id),
            isNull(omnichannelConnectors.deletedAt),
          ),
        )
        .returning();

      if (!deleted) {
        throw new NotFoundException('Konektor saluran tidak ditemukan.');
      }

      if (deleted.channelId) {
        await tx
          .update(waChannels)
          .set({
            status: ChannelStatus.DISCONNECTED,
            deletedAt: now,
            deletedBy: actor.userId ?? null,
            updatedAt: now,
          })
          .where(eq(waChannels.id, deleted.channelId));
      }

      await this.auditLogService.log(tx, {
        tenantId,
        actorUserId: actor.userId,
        actorEmail: actor.email,
        action: 'omnichannel_connector.deleted',
        targetType: 'omnichannel_connector',
        targetId: id,
        metadata: { name: deleted.name, channelType: deleted.channelType },
      });

      return { deleted: true };
    });
  }

  async getTelegramBotTokenByChannelId(
    tenantId: string,
    channelId: string,
  ): Promise<string | null> {
    const connector = await this.databaseService.runInTenantTransaction(
      tenantId,
      async (tx) => {
        const [conn] = await tx
          .select({ config: omnichannelConnectors.config })
          .from(omnichannelConnectors)
          .where(
            and(
              eq(omnichannelConnectors.channelId, channelId),
              eq(omnichannelConnectors.channelType, 'telegram'),
              eq(omnichannelConnectors.isActive, true),
              isNull(omnichannelConnectors.deletedAt),
            ),
          )
          .limit(1);
        return conn;
      },
    );

    const raw =
      typeof connector?.config?.botToken === 'string'
        ? connector.config.botToken.trim()
        : '';
    if (!raw) return null;

    try {
      return decryptSecretValue(this.cryptoService, raw) || null;
    } catch (err) {
      this.logger.warn(
        { tenantId, channelId, error: err instanceof Error ? err.message : 'decrypt_error' },
        'Failed to decrypt Telegram bot token',
      );
      return null;
    }
  }
}
