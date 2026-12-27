import { createHash, randomUUID } from 'crypto';
import { Injectable, Optional } from '@nestjs/common';
import { and, asc, desc, eq, gt, inArray, isNull, lte, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import {
  ActiveHandler,
  BotRole,
  evaluateLoyaltyTier,
  MessageDirection,
  normalizeInboundIdentifier,
  renderCtwaGreeting,
  RoutingPurpose,
  type CtwaAttributionRecord,
  type CtwaReferralPayload,
} from '@crm/shared';
import { CryptoService } from '../../common/crypto.service';
import { DatabaseService } from '../../database/database.service';
import {
  auditLogs,
  botConfigs,
  botIntentRules,
  botMediaLibrary,
  commerceOrders,
  contacts,
  conversations,
  ctwaCampaigns,
  ctwaEvents,
  loyaltyProgramConfigs,
  loyaltyRewards,
  loyaltyTransactions,
  messages,
  salesDeals,
  tenants,
  waChannels,
} from '../../database/schema';
import { InboxGateway } from '../inbox/inbox.gateway';
import { AiAdvisorService } from '../ai-advisor/ai-advisor.service';
import { CtwaCapiService, isCtwaMissingSchemaError } from '../crm/ctwa-capi.service';
import { OmnichannelService } from '../crm/omnichannel.service';
import { PartnerOfferEngineService } from '../partner-offers/partner-offer-engine.service';
import { RagSearchService } from '../knowledge/rag-search.service';
import { ChannelRouterService } from '../messaging/channel-router.service';
import { EvolutionApiClient } from '../messaging/clients/evolution-api.client';
import { RedisService } from '../redis/redis.service';
import { StorageService } from '../storage/storage.service';
import { BotSessionService } from './bot-session.service';
import {
  adjustToBusinessHours,
  analyzeCustomerBehavior,
  isWithinBusinessHours,
} from './business-hours.util';
import { FlowRunnerService } from './flow-runner.service';
import { HandoverService } from './handover.service';
import { LlmProviderAdapter, type LlmToolDefinition } from './llm-provider.adapter';
import { ProductDbConnectorService } from './product-db-connector.service';
import { WorkflowEngineService } from './workflow-engine.service';

const OPT_OUT_KEYWORDS = ['STOP', 'UNSUB', 'UNSUBSCRIBE', 'BERHENTI'];
const OPT_IN_KEYWORDS = ['START', 'MULAI', 'LANJUT PROMO'];
const HUMAN_HANDOVER_KEYWORDS = ['admin', 'cs', 'manusia', 'operator', 'customer service'];
const ANGRY_KEYWORDS = ['marah', 'kecewa', 'penipu', 'parah', 'lambat sekali', 'komplain keras'];
const BUYING_INTENT_KEYWORDS = [
  'harga',
  'beli',
  'pesan',
  'order',
  'stok',
  'ready',
  'diskon',
  'transfer',
  'bayar',
  'cod',
  'ongkir',
  'mau',
  'checkout',
  'ambil',
];
const FOLLOW_UP_DELAY_HOURS = 4;

@Injectable()
export class BotOrchestratorService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly ragSearchService: RagSearchService,
    private readonly llmAdapter: LlmProviderAdapter,
    private readonly handoverService: HandoverService,
    private readonly productDbConnector: ProductDbConnectorService,
    private readonly flowRunner: FlowRunnerService,
    private readonly workflowEngine: WorkflowEngineService,
    private readonly evolutionApiClient: EvolutionApiClient,
    private readonly channelRouter: ChannelRouterService,
    private readonly inboxGateway: InboxGateway,
    private readonly cryptoService: CryptoService,
    private readonly logger: PinoLogger,
    @Optional() private readonly aiAdvisorService?: AiAdvisorService,
    @Optional() private readonly partnerOfferEngine?: PartnerOfferEngineService,
    @Optional() private readonly ctwaCapiService?: CtwaCapiService,
    @Optional() private readonly botSessionService?: BotSessionService,
    @Optional() private readonly omnichannelService?: OmnichannelService,
    @Optional() private readonly storageService?: StorageService,
  ) {
    this.logger.setContext(BotOrchestratorService.name);
  }

  async handleManualHumanOutbound(params: {
    tenantId: string;
    channelId: string;
    phone: string;
    text: string;
    externalMessageId?: string;
  }): Promise<{ pausedBot: boolean; inserted: boolean; conversationId: string }> {
    const cleanPhone = normalizeInboundIdentifier(params.phone);
    const { conversation, outboundMsg, inserted } =
      await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
        const now = new Date();
        const [c] = await tx
          .insert(contacts)
          .values({
            tenantId: params.tenantId,
            phone: cleanPhone,
            lastActivityAt: now,
          })
          .onConflictDoUpdate({
            target: [contacts.tenantId, contacts.phone],
            set: { updatedAt: now, lastActivityAt: now },
          })
          .returning();

        const [existingConv] = await tx
          .select()
          .from(conversations)
          .where(
            and(
              eq(conversations.contactId, c.id),
              eq(conversations.channelId, params.channelId),
            ),
          )
          .limit(1);

        const conv =
          existingConv ??
          (
            await tx
              .insert(conversations)
              .values({
                tenantId: params.tenantId,
                contactId: c.id,
                channelId: params.channelId,
                activeHandler: ActiveHandler.HUMAN,
                handoverReason: 'Admin membalas langsung dari WhatsApp',
              })
              .returning()
          )[0];

        const [msg] = await tx
          .insert(messages)
          .values({
            tenantId: params.tenantId,
            conversationId: conv.id,
            channelId: params.channelId,
            direction: MessageDirection.OUTBOUND,
            senderType: ActiveHandler.HUMAN,
            content: params.text,
            externalMessageId: params.externalMessageId ?? null,
            status: 'sent',
          })
          .onConflictDoNothing()
          .returning();

        if (!msg) {
          return { conversation: conv, outboundMsg: null, inserted: false };
        }

        await tx
          .update(conversations)
          .set({ lastMessageAt: now, updatedAt: now })
          .where(eq(conversations.id, conv.id));

        return { conversation: conv, outboundMsg: msg, inserted: true };
      });

    if (inserted && outboundMsg) {
      this.inboxGateway.emitToTenant(params.tenantId, 'message:new', {
        conversationId: conversation.id,
        message: outboundMsg,
      });
    }

    let pausedBot = false;
    if (conversation.activeHandler !== ActiveHandler.HUMAN) {
      await this.handoverService.takeover(params.tenantId, conversation.id, {
        reason: 'Admin membalas langsung dari WhatsApp',
      });
      pausedBot = true;
    }

    return { pausedBot, inserted, conversationId: conversation.id };
  }

  async handleInboundMessage(params: {
    tenantId: string;
    channelId: string;
    phone: string;
    text: string;
    actionId?: string;
    externalMessageId?: string;
    referral?: CtwaReferralPayload;
    nfmResponseJson?: Record<string, unknown>;
    nfmFlowToken?: string;
  }): Promise<{ handledBy: string; skippedLlm: boolean; replyText?: string }> {
    const cleanPhone = normalizeInboundIdentifier(params.phone);

    // Permanent DB idempotency check (protects against webhook retries after Redis TTL expires)
    if (params.externalMessageId) {
      const existingMsg = await this.databaseService.runInTenantTransaction(
        params.tenantId,
        async (tx) => {
          const [row] = await tx
            .select({ id: messages.id })
            .from(messages)
            .where(eq(messages.externalMessageId, params.externalMessageId!))
            .limit(1);
          return row;
        },
      );
      if (existingMsg) {
        this.logger.info(
          { tenantId: params.tenantId, externalMessageId: params.externalMessageId },
          'Skipping duplicate inbound message (DB idempotency)',
        );
        return { handledBy: 'idempotent_duplicate', skippedLlm: true };
      }
    }

    // Upsert contact & conversation, and persist inbound message inside RLS transaction
    const { contact, conversation, inboundMsg, isDuplicate } =
      await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
        const now = new Date();
        const [c] = await tx
          .insert(contacts)
          .values({
            tenantId: params.tenantId,
            phone: cleanPhone,
            lastActivityAt: now,
          })
          .onConflictDoUpdate({
            target: [contacts.tenantId, contacts.phone],
            set: { updatedAt: now, lastActivityAt: now },
          })
          .returning();

        const [existingConv] = await tx
          .select()
          .from(conversations)
          .where(
            and(
              eq(conversations.contactId, c.id),
              eq(conversations.channelId, params.channelId),
            ),
          )
          .limit(1);

        const conv =
          existingConv ??
          (
            await tx
              .insert(conversations)
              .values({
                tenantId: params.tenantId,
                contactId: c.id,
                channelId: params.channelId,
                activeHandler: ActiveHandler.BOT_CS,
              })
              .returning()
          )[0];

        const [msg] = await tx
          .insert(messages)
          .values({
            tenantId: params.tenantId,
            conversationId: conv.id,
            channelId: params.channelId,
            direction: MessageDirection.INBOUND,
            senderType: 'customer',
            content: params.text,
            externalMessageId: params.externalMessageId ?? null,
          })
          .onConflictDoNothing()
          .returning();

        if (!msg) {
          return { contact: c, conversation: conv, inboundMsg: null, isDuplicate: true };
        }

        await tx
          .update(conversations)
          .set({
            lastMessageAt: new Date(),
            unreadCount: sql`${conversations.unreadCount} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(conversations.id, conv.id));

        return { contact: c, conversation: conv, inboundMsg: msg, isDuplicate: false };
      });

    if (isDuplicate || !inboundMsg) {
      return { handledBy: 'idempotent_duplicate', skippedLlm: true };
    }

    this.inboxGateway.emitToTenant(params.tenantId, 'message:new', {
      conversationId: conversation.id,
      message: inboundMsg,
    });
    // Analyze customer behavior & prospect interest on every inbound message
    const behavior = analyzeCustomerBehavior(params.text);
    const existingMeta = (contact.metadata as Record<string, unknown>) ?? {};
    const updatedMeta = {
      ...existingMeta,
      aiAnalysis: {
        interestLevel: behavior.interestLevel,
        sentiment: behavior.sentiment,
        behaviorSummary: behavior.behaviorSummary,
        lastAnalyzedAt: new Date().toISOString(),
      },
    };

    const [tenantRow] = await this.databaseService.db
      .select({ timezone: tenants.timezone, businessHours: tenants.businessHours })
      .from(tenants)
      .where(eq(tenants.id, params.tenantId))
      .limit(1);
    const tenantTz = tenantRow?.timezone || 'Asia/Jakarta';
    const startHour = tenantRow?.businessHours?.startHour ?? 8;
    const endHour = tenantRow?.businessHours?.endHour ?? 20;
    const followUpDelayHours = tenantRow?.businessHours?.followUpDelayHours ?? FOLLOW_UP_DELAY_HOURS;

    // STEP 1: Check Human Handover per conversation (Redis + DB conversations.active_handler)
    const cachedHandler = await this.redisService.client
      .get(`conv_handler:${params.tenantId}:${conversation.id}`)
      .catch(() => null);
    const activeHandler = cachedHandler || conversation.activeHandler;

    await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
      await tx
        .update(contacts)
        .set({
          leadScore: sql`${contacts.leadScore} + ${behavior.scoreDelta}`,
          metadata: updatedMeta,
          tags:
            behavior.suggestedTag && !contact.tags.includes(behavior.suggestedTag)
              ? sql`array_append(contacts.tags, ${behavior.suggestedTag})`
              : contact.tags,
          updatedAt: new Date(),
        })
        .where(eq(contacts.id, contact.id));
    });

    // Global Real-Time Exit: stop any active follow-up sequences immediately upon ANY customer reply
    // (must run BEFORE human-handover, opt-out, OOO, first_greeting, or CTWA early returns)
    void this.workflowEngine
      .handleExitEvent({
        tenantId: params.tenantId,
        contactId: contact.id,
        conversationId: conversation.id,
        eventType: 'contact_replied',
      })
      .catch(() => undefined);

    if (
      activeHandler === ActiveHandler.HUMAN ||
      conversation.activeHandler === ActiveHandler.HUMAN
    ) {
      await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
        await tx
          .update(conversations)
          .set({ followUpStatus: 'none', followUpDueAt: null })
          .where(eq(conversations.id, conversation.id));
      });
      this.logger.info(
        { tenantId: params.tenantId, conversationId: conversation.id },
        'Conversation is in human handover mode; skipping LLM call',
      );
      return { handledBy: ActiveHandler.HUMAN, skippedLlm: true };
    }

    // Redis mutex lock per conversationId with brief wait so rapid burst messages aren't dropped silently
    const convLockToken = this.botSessionService
      ? await this.botSessionService.acquireConversationLockWithWait(
          params.tenantId,
          conversation.id,
          { ttlSec: 25, maxWaitMs: 4500, retryDelayMs: 300 },
        )
      : null;
    if (this.botSessionService && !convLockToken) {
      this.logger.info(
        { tenantId: params.tenantId, conversationId: conversation.id },
        'Conversation lock still busy after wait; skipping duplicate burst execution',
      );
      return { handledBy: 'locked_burst_skip', skippedLlm: true };
    }

    try {
    // Re-check human handover after acquiring the lock (in case an agent took over while waiting)
    if (await this.isConversationHumanPaused(params.tenantId, conversation.id)) {
      this.logger.info(
        { tenantId: params.tenantId, conversationId: conversation.id },
        'Conversation switched to human mode while waiting for lock; skipping bot reply',
      );
      return { handledBy: ActiveHandler.HUMAN, skippedLlm: true };
    }
    // Reset previous countdown to 0 when customer continues chatting;
    // Start a fresh dynamic countdown (respecting tenant's businessHours) only if high buying intent.
    const lowerForIntent = params.text.toLowerCase();
    const hasBuyingIntent = BUYING_INTENT_KEYWORDS.some((kw) => lowerForIntent.includes(kw));
    await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
      if (hasBuyingIntent) {
        const rawDueAt = new Date(Date.now() + followUpDelayHours * 60 * 60 * 1000);
        const adjustedDueAt = adjustToBusinessHours(rawDueAt, tenantTz, startHour, endHour);
        await tx
          .update(conversations)
          .set({
            followUpStatus: 'pending',
            followUpDueAt: adjustedDueAt,
            buyingIntentTopic: params.text.slice(0, 180),
          })
          .where(eq(conversations.id, conversation.id));
      } else {
        await tx
          .update(conversations)
          .set({ followUpStatus: 'none', followUpDueAt: null })
          .where(eq(conversations.id, conversation.id));
      }
    });

    // STEP 2: Check Opt-Out / Opt-In & CTA Action
    const upperText = params.text.trim().toUpperCase();
    if (OPT_OUT_KEYWORDS.includes(upperText)) {
      await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
        const now = new Date();
        await tx
          .update(contacts)
          .set({
            optInBroadcast: false,
            optOutAt: now,
            optOutReason: 'Permintaan berhenti via WhatsApp',
            optOutSource: 'whatsapp_keyword',
            updatedAt: now,
          })
          .where(eq(contacts.id, contact.id));

        await tx.insert(auditLogs).values({
          tenantId: params.tenantId,
          actorEmail: cleanPhone,
          action: 'contact.opt_out',
          targetType: 'contact',
          targetId: contact.id,
          metadata: { source: 'whatsapp_keyword', keyword: upperText },
        });

        await tx
          .update(conversations)
          .set({ followUpStatus: 'none', followUpDueAt: null, updatedAt: now })
          .where(eq(conversations.id, conversation.id));
      });

      // Global Mandatory Opt-Out Exit across ALL active workflow executions
      void this.workflowEngine
        .handleExitEvent({
          tenantId: params.tenantId,
          contactId: contact.id,
          conversationId: conversation.id,
          eventType: 'opt_out',
        })
        .catch(() => undefined);

      const confirmText =
        'Baik, nomor Anda telah kami keluarkan dari daftar pesan promo. Ketik START kapan saja jika ingin berlangganan kembali.';
      await this.sendAndSaveBotReply(
        params.tenantId,
        conversation.id,
        params.channelId,
        cleanPhone,
        'system',
        RoutingPurpose.CS_SUPPORT,
        confirmText,
      );
      return { handledBy: 'opt_out', skippedLlm: true, replyText: confirmText };
    }

    if (OPT_IN_KEYWORDS.includes(upperText) && contact.optInBroadcast === false) {
      await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
        const now = new Date();
        await tx
          .update(contacts)
          .set({
            optInBroadcast: true,
            optOutAt: null,
            optOutReason: null,
            optOutSource: null,
            updatedAt: now,
          })
          .where(eq(contacts.id, contact.id));

        await tx.insert(auditLogs).values({
          tenantId: params.tenantId,
          actorEmail: cleanPhone,
          action: 'contact.opt_in',
          targetType: 'contact',
          targetId: contact.id,
          metadata: { source: 'whatsapp_keyword', keyword: upperText },
        });
      });

      const confirmText =
        'Terima kasih! Nomor Anda telah aktif kembali untuk menerima info & promo dari kami. Ketik STOP kapan saja untuk berhenti.';
      await this.sendAndSaveBotReply(
        params.tenantId,
        conversation.id,
        params.channelId,
        cleanPhone,
        'system',
        RoutingPurpose.CS_SUPPORT,
        confirmText,
      );
      return { handledBy: 'opt_in', skippedLlm: true, replyText: confirmText };
    }

    // STEP 2.2: Two-Way PIC WhatsApp Relay (PIC balas langsung via WA untuk diteruskan Bot ke pelanggan)
    const cleanSenderDigits = cleanPhone.replace(/\D/g, '').replace(/^0/, '62');
    const [isPicSender, picTicketTarget] = await (async () => {
      if (params.channelId && cleanSenderDigits.length >= 8 && params.text.trim()) {
        const [tenantRow, botList] = await Promise.all([
          this.databaseService.db
            .select({ quotas: tenants.quotas })
            .from(tenants)
            .where(eq(tenants.id, params.tenantId))
            .limit(1)
            .then((r) => r[0]),
          this.databaseService.runInTenantTransaction(params.tenantId, (tx) =>
            tx.select({ toolsConfig: botConfigs.toolsConfig }).from(botConfigs),
          ),
        ]);
        const picPhones = new Set<string>();
        const tPic = (tenantRow?.quotas as unknown as Record<string, unknown> | undefined)
          ?.escalationWaPhone;
        if (typeof tPic === 'string' && tPic.trim()) {
          picPhones.add(tPic.replace(/\D/g, '').replace(/^0/, '62'));
        }
        for (const b of botList) {
          const bPic = (b.toolsConfig as Record<string, unknown> | undefined)?.picWaPhone;
          if (typeof bPic === 'string' && bPic.trim()) {
            picPhones.add(bPic.replace(/\D/g, '').replace(/^0/, '62'));
          }
        }
        if (picPhones.has(cleanSenderDigits)) {
          const trimmedMsg = params.text.trim();
          const codeMatch = trimmedMsg.match(/^#([A-Za-z0-9]{6})\s+([\s\S]+)$/);
          if (codeMatch) {
            const convId = await this.redisService.client.get(
              `pic_ticket:${params.tenantId}:${codeMatch[1].toUpperCase()}`,
            );
            if (convId) return [true, { convId, note: codeMatch[2].trim() }] as const;
          } else {
            const convId = await this.redisService.client.get(
              `pic_latest_escalation:${params.tenantId}:${cleanSenderDigits}`,
            );
            if (convId) return [true, { convId, note: trimmedMsg }] as const;
          }
        }
      }
      return [false, null] as const;
    })();

    if (isPicSender && picTicketTarget && picTicketTarget.convId !== conversation.id) {
      try {
        const relayRes = await this.relayManagerAnswerViaBot({
          tenantId: params.tenantId,
          conversationId: picTicketTarget.convId,
          managerNote: picTicketTarget.note,
          managerName: contact.name || `PIC (${cleanSenderDigits})`,
        });
        await this.channelRouter.sendMessage({
          tenantId: params.tenantId,
          purpose: RoutingPurpose.CS_SUPPORT,
          recipientPhone: cleanPhone,
          preferredChannelId: params.channelId,
          text: `✅ Keputusan Anda (#${picTicketTarget.convId.slice(0, 6).toUpperCase()}) sudah dirangkai & dikirim oleh Bot ke pelanggan:\n\n"${relayRes.replyText}"`,
        });
        return { handledBy: 'pic_relay', skippedLlm: true, replyText: relayRes.replyText };
      } catch {
        // Fallback to normal flow if relay fails
      }
    }

    // STEP 2.4: Trigger first_greeting, out_of_office (business hours), & flow-aware rate-limit
    let sessionTtlMinutes = 30;
    let hasActiveFlow = false;
    try {
      const [priorMsgRow, activeSessCheck, primaryBotCfg] = await Promise.all([
        this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
          const [cntRow] = await tx
            .select({ cnt: sql<number>`count(*)::int` })
            .from(messages)
            .where(
              and(
                eq(messages.conversationId, conversation.id),
                sql`${messages.id} <> ${inboundMsg.id}`,
              ),
            );
          return cntRow;
        }),
        this.botSessionService
          ? this.botSessionService.getOrCreateSession({
              tenantId: params.tenantId,
              conversationId: conversation.id,
              contactId: contact.id,
            })
          : Promise.resolve(null),
        this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
          const [bound] = await tx
            .select({ botRole: botConfigs.botRole, toolsConfig: botConfigs.toolsConfig })
            .from(botConfigs)
            .where(
              and(
                eq(botConfigs.isActive, true),
                sql`(${botConfigs.channelId} = ${params.channelId} OR ${params.channelId} = ANY(${botConfigs.channelIds}))`,
              ),
            )
            .limit(1);
          if (bound) return bound;
          const [fallbackCs] = await tx
            .select({ botRole: botConfigs.botRole, toolsConfig: botConfigs.toolsConfig })
            .from(botConfigs)
            .where(eq(botConfigs.botRole, BotRole.BOT_CS))
            .limit(1);
          return fallbackCs;
        }),
      ]);

      const bTc = (primaryBotCfg?.toolsConfig as Record<string, unknown> | undefined) ?? {};
      sessionTtlMinutes = Math.min(
        Math.max(Number(bTc.sessionTimeoutMinutes ?? 30) || 30, 5),
        240,
      );
      hasActiveFlow = Boolean(activeSessCheck?.flowId);
      const isFirstMessage = (priorMsgRow?.cnt ?? 0) === 0;

      // Flow-aware rate-limit per kontak (anti-spam burst tanpa menghambat user mengisi form flow)
      if (this.botSessionService) {
        const rl = await this.botSessionService.checkContactReplyRateLimit(
          params.tenantId,
          cleanPhone,
          hasActiveFlow
            ? { minIntervalSec: 1, maxPerMinute: 15 }
            : { minIntervalSec: 2, maxPerMinute: 10 },
        );
        if (!rl.allowed) {
          this.logger.info(
            { tenantId: params.tenantId, phone: cleanPhone, reason: rl.reason, hasActiveFlow },
            'Bot reply rate-limited for contact burst',
          );
          return { handledBy: 'rate_limited', skippedLlm: true };
        }
      }

      if (isFirstMessage) {
        const wfGreet = await this.workflowEngine.evaluateAndRun({
          tenantId: params.tenantId,
          triggerType: 'first_greeting',
          contactId: contact.id,
          conversationId: conversation.id,
          channelId: params.channelId,
          phone: cleanPhone,
          text: params.text,
          contactName: contact.name,
        });
        if (wfGreet.handedOver) {
          return { handledBy: ActiveHandler.HUMAN, skippedLlm: true };
        }
      }

      const oooStart = typeof bTc.businessHoursStart === 'number' ? bTc.businessHoursStart : startHour;
      const oooEnd = typeof bTc.businessHoursEnd === 'number' ? bTc.businessHoursEnd : endHour;
      const oooWorkDays = Array.isArray(bTc.workDays) ? (bTc.workDays as number[]) : undefined;
      const isOutsideNow = !isWithinBusinessHours(new Date(), tenantTz, oooStart, oooEnd, oooWorkDays);

      if (!hasActiveFlow && isOutsideNow) {
        const oooCooldownKey = `ooo_sent:${params.tenantId}:${conversation.id}`;
        const alreadySentOoo = await this.redisService.client.get(oooCooldownKey).catch(() => null);

        if (!alreadySentOoo) {
          const wfOoo = await this.workflowEngine.evaluateAndRun({
            tenantId: params.tenantId,
            triggerType: 'out_of_office',
            contactId: contact.id,
            conversationId: conversation.id,
            channelId: params.channelId,
            phone: cleanPhone,
            text: params.text,
            contactName: contact.name,
          });
          if (wfOoo.handedOver) {
            return { handledBy: ActiveHandler.HUMAN, skippedLlm: true };
          }

          if (
            bTc.outOfOfficeEnabled === true &&
            typeof bTc.outOfOfficeMessage === 'string' &&
            bTc.outOfOfficeMessage.trim()
          ) {
            const oooReply = bTc.outOfOfficeMessage.trim();
            await this.redisService.client.set(oooCooldownKey, '1', 'EX', 14400).catch(() => null);
            await this.sendAndSaveBotReply(
              params.tenantId,
              conversation.id,
              params.channelId,
              cleanPhone,
              primaryBotCfg?.botRole ?? BotRole.BOT_CS,
              RoutingPurpose.CS_SUPPORT,
              oooReply,
              undefined,
              { preserveHandler: true },
            );
            return { handledBy: 'out_of_office', skippedLlm: true, replyText: oooReply };
          }
        } else if (bTc.outOfOfficeEnabled === true && bTc.outOfOfficePauseBot === true) {
          return { handledBy: 'out_of_office_silent', skippedLlm: true };
        }
      }
    } catch (err) {
      this.logger.warn(
        { tenantId: params.tenantId, error: err instanceof Error ? err.message : 'Trigger error' },
        'first_greeting / out_of_office check failed (non-fatal)',
      );
    }

    // STEP 2.5: Click-to-WhatsApp Ads (CTWA) Attribution & WhatsApp Flows
    const ctwaResult = await this.detectAndRecordCtwaAttribution({
      tenantId: params.tenantId,
      contactId: contact.id,
      contactName: contact.name,
      conversationId: conversation.id,
      channelId: params.channelId,
      text: params.text,
      referral: params.referral,
    });

    if (ctwaResult?.handedOver) {
      await this.handoverService.requestHandover({
        tenantId: params.tenantId,
        conversationId: conversation.id,
        phone: cleanPhone,
        channelId: params.channelId,
        contactId: contact.id,
        reason: `Lead dari Iklan CTWA: ${ctwaResult.campaignName || 'Meta Ads'}`,
        notifyCustomer: false,
      });
      return { handledBy: ActiveHandler.HUMAN, skippedLlm: true };
    }

    // Evaluate Operational Automation Workflows sequentially so assign_agent immediately stops the bot
    try {
      if (ctwaResult) {
        const wfCtwa = await this.workflowEngine.evaluateAndRun({
          tenantId: params.tenantId,
          triggerType: 'ctwa_lead',
          contactId: contact.id,
          conversationId: conversation.id,
          channelId: params.channelId,
          phone: cleanPhone,
          text: params.text,
          contactName: contact.name,
          triggerPayload: {
            campaignName: ctwaResult.campaignName ?? null,
            flowId: ctwaResult.flowId ?? null,
            adSource: params.referral?.sourceType ?? 'ctwa',
            sourceId: params.referral?.sourceId ?? null,
          },
        });
        if (wfCtwa.handedOver) {
          return { handledBy: ActiveHandler.HUMAN, skippedLlm: true };
        }
      }

      const wfKeyword = await this.workflowEngine.evaluateAndRun({
        tenantId: params.tenantId,
        triggerType: 'keyword_match',
        contactId: contact.id,
        conversationId: conversation.id,
        channelId: params.channelId,
        phone: cleanPhone,
        text: params.text,
        contactName: contact.name,
      });
      if (wfKeyword.handedOver) {
        return { handledBy: ActiveHandler.HUMAN, skippedLlm: true };
      }

      const wfGeneral = await this.workflowEngine.evaluateAndRun({
        tenantId: params.tenantId,
        triggerType: 'message_received',
        contactId: contact.id,
        conversationId: conversation.id,
        channelId: params.channelId,
        phone: cleanPhone,
        text: params.text,
        contactName: contact.name,
      });
      if (wfGeneral.handedOver) {
        return { handledBy: ActiveHandler.HUMAN, skippedLlm: true };
      }
    } catch (err) {
      this.logger.warn(
        { tenantId: params.tenantId, error: err instanceof Error ? err.message : 'Workflow error' },
        'Workflow evaluation failed (non-fatal)',
      );
    }
    const channelRow = await this.databaseService.runInTenantTransaction(
      params.tenantId,
      async (tx) => {
        const [ch] = await tx
          .select({ engineType: waChannels.engineType, instanceName: waChannels.instanceName })
          .from(waChannels)
          .where(eq(waChannels.id, params.channelId))
          .limit(1);
        return ch;
      },
    );

    const flowResult = await this.flowRunner.processInbound({
      tenantId: params.tenantId,
      contactId: contact.id,
      conversationId: conversation.id,
      contactName: contact.name,
      inboundText: params.text,
      engineType: channelRow?.engineType,
      forcedFlowId: ctwaResult?.flowId ?? null,
      nfmResponseJson: params.nfmResponseJson,
      nfmFlowToken: params.nfmFlowToken,
      externalMessageId: params.externalMessageId,
      channelId: params.channelId,
      phone: cleanPhone,
      botRole: conversation.activeHandler,
      ttlMinutes: sessionTtlMinutes,
    });

    if (flowResult.handled) {
      if (flowResult.duplicate) {
        return { handledBy: 'wa_flow', skippedLlm: true };
      }

      // Always trigger flow_completed workflows (including nfm_reply without replyText or with handover)
      if (flowResult.completed) {
        void this.workflowEngine.evaluateAndRun({
          tenantId: params.tenantId,
          triggerType: 'flow_completed',
          contactId: contact.id,
          conversationId: conversation.id,
          channelId: params.channelId,
          phone: cleanPhone,
          text: params.text,
          contactName: contact.name,
          triggerPayload: {
            event: 'whatsapp_flow_submitted',
            flowId: flowResult.flowId ?? null,
            flowName: flowResult.flowName ?? null,
            submissionId: flowResult.submissionId ?? null,
            dealId: flowResult.dealId ?? null,
            source: flowResult.source ?? 'conversational',
            answers: flowResult.answers ?? {},
            waMessageId: params.externalMessageId ?? null,
          },
        });
      }

      if (flowResult.nativeFlow && channelRow?.instanceName) {
        if (await this.isConversationHumanPaused(params.tenantId, conversation.id)) {
          return { handledBy: ActiveHandler.HUMAN, skippedLlm: true };
        }
        try {
          await this.evolutionApiClient.sendNativeFlow(
            channelRow.instanceName,
            cleanPhone,
            flowResult.nativeFlow,
          );
          await this.markSystemOutboundMarker(params.tenantId, params.channelId, cleanPhone);
        } catch {
          // Non-fatal in offline/test mode
        }
        const flowIntro = `📋 ${flowResult.nativeFlow.headerText}\n${flowResult.nativeFlow.bodyText}`;
        await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
          const [msg] = await tx
            .insert(messages)
            .values({
              tenantId: params.tenantId,
              conversationId: conversation.id,
              channelId: params.channelId,
              direction: MessageDirection.OUTBOUND,
              senderType: 'wa_flow',
              content: flowIntro,
            })
            .returning();
          this.inboxGateway.emitToTenant(params.tenantId, 'message:new', {
            conversationId: conversation.id,
            message: msg,
          });
        });
        return { handledBy: 'wa_flow', skippedLlm: true, replyText: flowIntro };
      }

      if (flowResult.handedOver) {
        if (flowResult.replyText) {
          await this.sendAndSaveBotReply(
            params.tenantId,
            conversation.id,
            params.channelId,
            cleanPhone,
            'wa_flow',
            RoutingPurpose.CS_SUPPORT,
            flowResult.replyText,
            undefined,
            { preserveHandler: true, bypassHumanGuard: true },
          );
        }
        return {
          handledBy: ActiveHandler.HUMAN,
          skippedLlm: true,
          replyText: flowResult.replyText,
        };
      }

      if (flowResult.replyText) {
        // Try native interactive Buttons when available (Cloud API native, Baileys automatic fallback via ChannelRouterService)
        if (
          flowResult.interactiveButtons &&
          flowResult.interactiveButtons.buttons.length > 0 &&
          channelRow?.engineType !== 'TELEGRAM' &&
          channelRow?.engineType !== 'WEB_CHAT'
        ) {
          if (await this.isConversationHumanPaused(params.tenantId, conversation.id)) {
            return { handledBy: ActiveHandler.HUMAN, skippedLlm: true };
          }
          let buttonsSent = false;
          try {
            if (channelRow?.instanceName) {
              await this.evolutionApiClient.sendPresence(channelRow.instanceName, cleanPhone, {
                presence: 'composing',
                delayMs: 600,
              });
              await new Promise((r) => setTimeout(r, 600));
            }
            if (await this.isConversationHumanPaused(params.tenantId, conversation.id)) {
              return { handledBy: ActiveHandler.HUMAN, skippedLlm: true };
            }
            await this.channelRouter.sendMessage({
              tenantId: params.tenantId,
              purpose: RoutingPurpose.SALES_CONVERSATION,
              recipientPhone: cleanPhone,
              preferredChannelId: params.channelId,
              text: flowResult.interactiveButtons.bodyText,
              ctas: flowResult.interactiveButtons.buttons.map((b) => ({
                type: 'quick_reply' as const,
                id: b.id,
                label: b.title,
              })),
              ctaFallbackMode: 'NUMBERED_TEXT',
            });
            buttonsSent = true;
          } catch (err) {
            this.logger.warn(
              {
                tenantId: params.tenantId,
                error: err instanceof Error ? err.message : 'sendButtons failed',
              },
              'Interactive buttons delivery failed; falling back to numbered text',
            );
          }

          if (buttonsSent) {
            const saved = await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
              const [msg] = await tx
                .insert(messages)
                .values({
                  tenantId: params.tenantId,
                  conversationId: conversation.id,
                  channelId: params.channelId,
                  direction: MessageDirection.OUTBOUND,
                  senderType: 'wa_flow',
                  content: flowResult.replyText!,
                })
                .returning();
              await tx
                .update(conversations)
                .set({ lastMessageAt: new Date(), updatedAt: new Date() })
                .where(eq(conversations.id, conversation.id));
              return msg;
            });
            this.inboxGateway.emitToTenant(params.tenantId, 'message:new', {
              conversationId: conversation.id,
              message: saved,
            });
            return { handledBy: 'wa_flow', skippedLlm: true, replyText: flowResult.replyText };
          }
        }
        // Try native WhatsApp List Menu when available; gracefully fallback to numbered text
        if (
          flowResult.interactiveList &&
          channelRow?.instanceName &&
          channelRow.engineType !== 'TELEGRAM' &&
          channelRow.engineType !== 'WEB_CHAT'
        ) {
          if (await this.isConversationHumanPaused(params.tenantId, conversation.id)) {
            return { handledBy: ActiveHandler.HUMAN, skippedLlm: true };
          }
          let listSent = false;
          try {
            await this.evolutionApiClient.sendPresence(channelRow.instanceName, cleanPhone, {
              presence: 'composing',
              delayMs: 700,
            });
            await new Promise((r) => setTimeout(r, 700));
            if (await this.isConversationHumanPaused(params.tenantId, conversation.id)) {
              return { handledBy: ActiveHandler.HUMAN, skippedLlm: true };
            }
            const sendRes = await this.evolutionApiClient.sendList(
              channelRow.instanceName,
              cleanPhone,
              flowResult.interactiveList,
            );
            await this.markSystemOutboundMarker(
              params.tenantId,
              params.channelId,
              cleanPhone,
              sendRes?.messageId,
            );
            listSent = true;
          } catch (err) {
            this.logger.warn(
              { tenantId: params.tenantId, error: err instanceof Error ? err.message : 'sendList failed' },
              'Interactive sendList failed; falling back to numbered text',
            );
          }

          if (listSent) {
            const saved = await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
              const [msg] = await tx
                .insert(messages)
                .values({
                  tenantId: params.tenantId,
                  conversationId: conversation.id,
                  channelId: params.channelId,
                  direction: MessageDirection.OUTBOUND,
                  senderType: 'wa_flow',
                  content: flowResult.replyText!,
                })
                .returning();
              await tx
                .update(conversations)
                .set({ lastMessageAt: new Date(), updatedAt: new Date() })
                .where(eq(conversations.id, conversation.id));
              return msg;
            });
            this.inboxGateway.emitToTenant(params.tenantId, 'message:new', {
              conversationId: conversation.id,
              message: saved,
            });
            return { handledBy: 'wa_flow', skippedLlm: true, replyText: flowResult.replyText };
          }
        }

        await this.sendAndSaveBotReply(
          params.tenantId,
          conversation.id,
          params.channelId,
          cleanPhone,
          'wa_flow',
          RoutingPurpose.SALES_CONVERSATION,
          flowResult.replyText,
        );
        return { handledBy: 'wa_flow', skippedLlm: true, replyText: flowResult.replyText };
      }
    }

    if (ctwaResult?.defaultGreeting) {
      await this.sendAndSaveBotReply(
        params.tenantId,
        conversation.id,
        params.channelId,
        cleanPhone,
        'ctwa_auto',
        RoutingPurpose.SALES_CONVERSATION,
        ctwaResult.defaultGreeting,
      );
      return { handledBy: 'ctwa_auto', skippedLlm: true, replyText: ctwaResult.defaultGreeting };
    }

    // STEP 2.8: Instant Loyalty Points & Tier Check via WhatsApp
    if (/^(cek\s*poin|poin\s*saya|loyalty|cek\s*member|tier\s*saya)$/i.test(params.text.trim())) {
      const loyaltyData = await this.databaseService.runInTenantTransaction(
        params.tenantId,
        async (tx) => {
          const in30Days = new Date(Date.now() + 30 * 86_400_000);
          const [rewardsList, [cfg], [expRow]] = await Promise.all([
            tx
              .select({
                title: loyaltyRewards.title,
                pointsRequired: loyaltyRewards.pointsRequired,
                minTier: loyaltyRewards.minTier,
              })
              .from(loyaltyRewards)
              .where(
                and(
                  eq(loyaltyRewards.isActive, true),
                  isNull(loyaltyRewards.deletedAt),
                  gt(loyaltyRewards.stockQty, 0),
                ),
              )
              .orderBy(asc(loyaltyRewards.pointsRequired))
              .limit(6),
            tx
              .select({
                tiers: loyaltyProgramConfigs.tiers,
                tierEvaluationMode: loyaltyProgramConfigs.tierEvaluationMode,
              })
              .from(loyaltyProgramConfigs)
              .limit(1),
            tx
              .select({
                expiring30d: sql<number>`COALESCE(SUM(${loyaltyTransactions.remainingPoints}), 0)::int`,
                earliestExpiry: sql<Date | null>`MIN(${loyaltyTransactions.expiresAt})`,
              })
              .from(loyaltyTransactions)
              .where(
                and(
                  eq(loyaltyTransactions.contactId, contact.id),
                  gt(loyaltyTransactions.remainingPoints, 0),
                  sql`${loyaltyTransactions.expiresAt} IS NOT NULL`,
                  lte(loyaltyTransactions.expiresAt, in30Days),
                ),
              ),
          ]);
          return { rewardsList, cfg, expRow };
        },
      );

      const currentPoints = contact.loyaltyPoints ?? 0;
      const evalMetric =
        loyaltyData.cfg?.tierEvaluationMode === 'total_spend'
          ? Number(contact.loyaltyTotalSpend ?? 0)
          : Math.max(contact.loyaltyLifetimePoints ?? 0, currentPoints);
      const tierInfo = evaluateLoyaltyTier(evalMetric, loyaltyData.cfg?.tiers);

      const nextTierLine = tierInfo.nextTier
        ? loyaltyData.cfg?.tierEvaluationMode === 'total_spend'
          ? `\n• Progres ke *${tierInfo.nextTier}*: kurang belanja Rp ${tierInfo.pointsToNextTier.toLocaleString('id-ID')}`
          : `\n• Progres ke *${tierInfo.nextTier}*: kurang *${tierInfo.pointsToNextTier.toLocaleString('id-ID')} poin*`
        : `\n• Anda sudah berada di tier tertinggi (*${tierInfo.tier}*)!`;

      const exp30 = loyaltyData.expRow?.expiring30d ?? 0;
      const expLine =
        exp30 > 0 && loyaltyData.expRow?.earliestExpiry
          ? `\n⚠️ *${exp30.toLocaleString('id-ID')} poin* akan kedaluwarsa mulai ${new Date(
              loyaltyData.expRow.earliestExpiry,
            ).toLocaleDateString('id-ID', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              timeZone: 'Asia/Jakarta',
            })}.`
          : '';

      const rewardLines = loyaltyData.rewardsList.length
        ? `\n\n🎁 *Hadiah yang Tersedia:*\n${loyaltyData.rewardsList
            .map((r) => {
              const ready = currentPoints >= r.pointsRequired ? '✅' : '🔒';
              return `${ready} ${r.title} (${r.pointsRequired.toLocaleString('id-ID')} poin)`;
            })
            .join('\n')}`
        : '';

      const loyaltyReply = `🌟 *Info Member Loyalty Anda*\n• Tier: *${contact.loyaltyTier || tierInfo.tier}* (Pengali ${tierInfo.multiplier}x)\n• Saldo Poin: *${currentPoints.toLocaleString('id-ID')} poin*${nextTierLine}${expLine}${rewardLines}`;
      await this.sendAndSaveBotReply(
        params.tenantId,
        conversation.id,
        params.channelId,
        cleanPhone,
        'loyalty_bot',
        RoutingPurpose.CS_SUPPORT,
        loyaltyReply,
      );
      return { handledBy: 'loyalty_bot', skippedLlm: true, replyText: loyaltyReply };
    }

    // STEP 3: Check dynamic Intent Rules table first, then channel-bound bot, then fallback router
    const matchedRule = await this.matchIntentRule(params.tenantId, params.text);
    if (matchedRule && matchedRule.targetBotRole === ActiveHandler.HUMAN) {
      await this.handoverService.requestHandover({
        tenantId: params.tenantId,
        conversationId: conversation.id,
        phone: cleanPhone,
        channelId: params.channelId,
        reason: `Intent: ${matchedRule.intentName}`,
      });
      return { handledBy: ActiveHandler.HUMAN, skippedLlm: true };
    }

    const channelBoundBots = await this.databaseService.runInTenantTransaction(
      params.tenantId,
      async (tx) => {
        return tx
          .select({ botRole: botConfigs.botRole })
          .from(botConfigs)
          .where(
            and(
              eq(botConfigs.isActive, true),
              sql`(${botConfigs.channelId} = ${params.channelId} OR ${params.channelId} = ANY(${botConfigs.channelIds}))`,
            ),
          );
      },
    );

    const boundRoles = channelBoundBots.map((r) => r.botRole);
    let targetBot: string;
    if (boundRoles.length === 1) {
      targetBot = boundRoles[0]!;
    } else if (boundRoles.length > 1) {
      if (matchedRule && boundRoles.includes(matchedRule.targetBotRole)) {
        targetBot = matchedRule.targetBotRole;
      } else {
        const classified = await this.classifyIntent(
          params.tenantId,
          params.text,
          params.actionId,
          activeHandler,
        );
        targetBot = boundRoles.includes(classified) ? classified : boundRoles[0]!;
      }
    } else {
      targetBot =
        matchedRule?.targetBotRole ??
        (await this.classifyIntent(
          params.tenantId,
          params.text,
          params.actionId,
          activeHandler,
        ));
    }

    // Check explicit human handover triggers before calling LLM
    const lowerText = params.text.toLowerCase();
    if (
      HUMAN_HANDOVER_KEYWORDS.some((kw) => lowerText.includes(kw)) ||
      ANGRY_KEYWORDS.some((kw) => lowerText.includes(kw))
    ) {
      await this.handoverService.requestHandover({
        tenantId: params.tenantId,
        conversationId: conversation.id,
        phone: cleanPhone,
        channelId: params.channelId,
        reason: 'Pelanggan meminta bicara dengan admin atau terdeteksi butuh penanganan khusus',
      });
      return { handledBy: ActiveHandler.HUMAN, skippedLlm: true };
    }

    if (matchedRule?.autoReplyTemplate?.trim()) {
      const dynamicReply = await this.renderTenantTemplate(
        params.tenantId,
        matchedRule.autoReplyTemplate,
        contact.name,
      );
      const replyPurpose =
        targetBot === BotRole.BOT_SALES ? RoutingPurpose.SALES_CONVERSATION : RoutingPurpose.CS_SUPPORT;
      await this.sendAndSaveBotReply(
        params.tenantId,
        conversation.id,
        params.channelId,
        cleanPhone,
        targetBot,
        replyPurpose,
        dynamicReply,
      );
      return { handledBy: targetBot, skippedLlm: true, replyText: dynamicReply };
    }

    return this.executeBot({
      tenantId: params.tenantId,
      botRole: targetBot,
      conversationId: conversation.id,
      contactId: contact.id,
      channelId: params.channelId,
      phone: cleanPhone,
      userText: params.text,
      actionId: params.actionId,
      attitudeOverride: matchedRule?.attitudePrompt,
    });
    } finally {
      if (this.botSessionService && convLockToken) {
        await this.botSessionService.releaseConversationLock(params.tenantId, conversation.id, convLockToken);
      }
    }
  }

  async buildPromptWithPartnerOffer(
    tenantId: string,
    botRole: string,
    contactId: string,
    basePrompt: string,
  ): Promise<string> {
    if (botRole !== BotRole.BOT_SALES && botRole !== 'sales') return basePrompt;
    const offerCtx = this.partnerOfferEngine
      ? await this.partnerOfferEngine.getBotSalesOfferContext(tenantId, contactId).catch(() => null)
      : null;
    if (!offerCtx?.contextBlock) return basePrompt;
    return `${basePrompt}\n\n${offerCtx.contextBlock}`;
  }

  async buildPromptWithDailyDirective(
    tenantId: string,
    botRole: string,
    basePrompt: string,
  ): Promise<string> {
    const directive = this.aiAdvisorService
      ? await this.aiAdvisorService.getActiveBotDirective(tenantId, botRole).catch(() => '')
      : '';
    if (!directive) return basePrompt;
    return `${basePrompt}\n\n## Fokus Taktis Hari Ini (Berlaku 24 Jam)\n${directive}`;
  }

  private buildEffectiveSystemPrompt(
    config: Awaited<ReturnType<BotOrchestratorService['getBotConfig']>> | undefined,
    fallbackPrompt: string,
    attitudeOverride?: string,
    hasOngoingHistory = false,
  ): string {
    const base = config?.systemPrompt ?? fallbackPrompt;
    const tc = (config?.toolsConfig ?? {}) as {
      replyLength?: 'short' | 'normal' | 'detailed';
      toneStyle?: 'warm_emoji' | 'formal' | 'casual';
      fallbackMessage?: string;
      autoHandover?: boolean;
      strictGrounding?: boolean;
      lowConfidenceHandover?: boolean;
    };

    const directives: string[] = [];
    if (tc.replyLength === 'short') {
      directives.push('Panjang Jawaban: Singkat & padat (maksimal 2-3 kalimat, nyaman di WhatsApp).');
    } else if (tc.replyLength === 'detailed') {
      directives.push('Panjang Jawaban: Detail, terstruktur rapi, dan lengkap dengan poin-poin jika perlu.');
    }

    if (tc.toneStyle === 'formal') {
      directives.push('Gaya Bahasa: Sopan, formal, rapi, minim emotikon.');
    } else if (tc.toneStyle === 'casual') {
      directives.push('Gaya Bahasa: Santai, akrab, dan bersahabat.');
    } else if (tc.toneStyle === 'warm_emoji') {
      directives.push('Gaya Bahasa: Hangat, ramah, gunakan emotikon secara wajar dan sopan.');
    }

    if (tc.fallbackMessage && tc.fallbackMessage.trim()) {
      directives.push(
        `Jika informasi tidak tersedia di data/katalog, sampaikan dengan sopan: "${tc.fallbackMessage.trim()}"`,
      );
    }

    if (tc.autoHandover === false) {
      directives.push('Jangan mengalihkan ke admin manusia kecuali pelanggan meminta secara eksplisit.');
    }

    if (tc.strictGrounding !== false) {
      directives.push(
        'Anti-Halusinasi (Strict Grounding): HANYA jawab berdasarkan data Knowledge Base, Katalog Produk, Promo, Galeri, Arahan Harian, dan konteks resmi yang diberikan. DILARANG mengarang harga, stok, nomor rekening, diskon, atau kebijakan yang tidak tercantum.',
      );
      directives.push(
        'Jika data belum tersedia atau Anda tidak yakin, akui dengan sopan bahwa informasi tersebut belum ada di data resmi dan tawarkan untuk menyambungkan pelanggan ke Admin/CS manusia.',
      );
    }

    if (tc.lowConfidenceHandover === true) {
      directives.push(
        'Jika pertanyaan pelanggan benar-benar di luar konteks bisnis/data resmi dan membutuhkan bantuan manusia, akhiri jawaban dengan penanda persis [HANDOVER_RECOMMENDED].',
      );
    }

    const parts = [base];
    if (directives.length > 0) {
      parts.push(`Preferensi Pengaturan Bot:\n- ${directives.join('\n- ')}`);
    }
    if (attitudeOverride) {
      parts.push(`Sikap Khusus untuk Intent Ini:\n${attitudeOverride}`);
    }
    if (hasOngoingHistory) {
      parts.push(
        [
          'ATURAN PERCAKAPAN BERJALAN & KONSISTENSI JAWABAN (WAJIB):',
          '1. Percakapan ini sudah berlangsung sebelumnya (lihat riwayat chat). DILARANG mengulang ucapan salam pembuka ("Assalamualaikum", "Halo", "Selamat pagi/siang/sore") atau memperkenalkan diri lagi kecuali pelanggan baru saja mengucapkan salam.',
          '2. Tinjau jawaban Anda sebelumnya terlebih dahulu: pastikan nama panggilan, persona, harga, stok, promo, dan janji tindak lanjut tetap KONSISTEN dan tidak bertentangan.',
          '3. Jangan mengulang penawaran produk atau file yang baru saja ditawarkan/ditolak; langsung lanjutkan dan jawab inti pertanyaan secara natural.',
        ].join('\n'),
      );
    }
    return parts.join('\n\n');
  }

  private async getBotMediaItems(tenantId: string, botRole: string) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx
        .select()
        .from(botMediaLibrary)
        .where(
          and(
            inArray(botMediaLibrary.botRole, [botRole, 'all']),
            eq(botMediaLibrary.isActive, true),
          ),
        );
    });
  }

  private buildMediaLibraryContext(
    mediaItems: Awaited<ReturnType<BotOrchestratorService['getBotMediaItems']>>,
  ) {
    if (mediaItems.length === 0) {
      return { chunk: null as string | null, tool: null };
    }
    const lines = mediaItems.map(
      (m) =>
        `[mediaId=${m.id}] Judul: "${m.title}" | Tipe: ${m.mediaType === 'image' ? 'Gambar' : 'PDF/Dokumen'} | File: ${m.fileName}${m.description ? ` | Info: ${m.description}` : ''}${m.keywords ? ` | Kata Kunci: ${m.keywords}` : ''}${m.fallbackUrl ? ` | Link Lengkap: ${m.fallbackUrl}` : ''}${m.aiSummary ? `\n   Ringkasan Isi yang Dipelajari AI: ${m.aiSummary}` : ''}`,
    );
    const chunk = [
      'Galeri File / Katalog Bot yang SEDANG AKTIF (hanya item aktif ini yang boleh dipakai, disimpulkan, dan dikirim ke pelanggan):',
      ...lines,
      'Aturan Galeri & Pengiriman File:',
      '- Gunakan Ringkasan Isi yang Dipelajari AI dari Galeri Aktif di atas untuk menyimpulkan dan menjawab pertanyaan pelanggan secara akurat.',
      '- HANYA tawarkan dan kirim file yang tercantum di Galeri Aktif di atas (katalog lama yang dinonaktifkan sudah disaring otomatis).',
      '- Jika pelanggan meminta gambar/katalog/file produk tertentu yang tidak ada spesifiknya, tawarkan dengan ramah file/katalog relevan yang AKTIF di atas.',
      '- Jika pelanggan setuju ("iya boleh", "kirim dong", "mau") atau langsung meminta file tersebut, WAJIB panggil tool send_library_media dengan mediaId yang sesuai, dan sertakan Link Lengkap jika ada.',
    ].join('\n');

    const tool = {
      name: 'send_library_media',
      description: 'Kirim file PDF katalog, brosur, atau gambar dari Library Bot ke pelanggan.',
      parameters: {
        type: 'object',
        properties: {
          mediaId: { type: 'string', description: 'ID file dari Library Bot' },
          caption: { type: 'string', description: 'Pesan pengantar ramah untuk file tersebut' },
        },
        required: ['mediaId'],
      },
    };

    return { chunk, tool };
  }

  async simulateBotChat(params: {
    tenantId: string;
    botRole: string;
    message: string;
    history?: Array<{ role: 'user' | 'model'; text: string }>;
    simulateOutsideHours?: boolean;
  }) {
    const [config, [tenantRow], matchedRule] = await Promise.all([
      this.getBotConfig(params.tenantId, params.botRole),
      this.databaseService.db
        .select({ timezone: tenants.timezone, businessHours: tenants.businessHours })
        .from(tenants)
        .where(eq(tenants.id, params.tenantId))
        .limit(1),
      this.matchIntentRule(params.tenantId, params.message),
    ]);

    const tc = (config?.toolsConfig ?? {}) as Record<string, unknown>;
    const strictGroundingActive = tc.strictGrounding !== false;
    const maxTokensPerSession = Number(tc.maxTokensPerSession ?? 15000) || 15000;
    const sessionTimeoutMinutes = Number(tc.sessionTimeoutMinutes ?? 30) || 30;
    const tz = tenantRow?.timezone || 'Asia/Jakarta';
    const startHour =
      typeof tc.businessHoursStart === 'number'
        ? tc.businessHoursStart
        : (tenantRow?.businessHours?.startHour ?? 8);
    const endHour =
      typeof tc.businessHoursEnd === 'number'
        ? tc.businessHoursEnd
        : (tenantRow?.businessHours?.endHour ?? 20);
    const workDays = Array.isArray(tc.workDays) ? (tc.workDays as number[]) : undefined;
    const isOutsideHours =
      params.simulateOutsideHours === true
        ? true
        : !isWithinBusinessHours(new Date(), tz, startHour, endHour, workDays);

    const lowerMsg = params.message.toLowerCase();
    const keywordHandover =
      HUMAN_HANDOVER_KEYWORDS.some((kw) => lowerMsg.includes(kw)) ||
      ANGRY_KEYWORDS.some((kw) => lowerMsg.includes(kw)) ||
      matchedRule?.targetBotRole === ActiveHandler.HUMAN;

    if (
      tc.outOfOfficeEnabled === true &&
      isOutsideHours &&
      typeof tc.outOfOfficeMessage === 'string' &&
      tc.outOfOfficeMessage.trim()
    ) {
      return {
        botRole: params.botRole,
        reply: tc.outOfOfficeMessage.trim(),
        attachments: [],
        ragMatches: [],
        tokensUsed: 0,
        sandboxMeta: {
          triggeredRule: 'out_of_office',
          matchedIntent: matchedRule?.intentName ?? null,
          isOutsideHours: true,
          wouldTriggerHandover: keywordHandover,
          strictGroundingActive,
          maxTokensPerSession,
          sessionTimeoutMinutes,
        },
      };
    }

    const ragChunks = await this.ragSearchService.search({
      tenantId: params.tenantId,
      botRole: params.botRole,
      query: params.message,
    });

    const dbCatalogChunks = await this.productDbConnector.queryCatalogForBot(
      params.tenantId,
      params.botRole,
      params.message,
    );

    const mediaItems = await this.getBotMediaItems(params.tenantId, params.botRole);
    const mediaCtx = this.buildMediaLibraryContext(mediaItems);

    let apiKeyOverride: string | undefined;
    if (config?.encryptedApiKeys) {
      try {
        apiKeyOverride = this.cryptoService.decrypt(config.encryptedApiKeys);
      } catch {
        this.logger.warn(
          { tenantId: params.tenantId, botRole: params.botRole },
          'Failed to decrypt bot API key in simulateBotChat',
        );
      }
    }

    const contextChunks = [
      ...ragChunks.map((c) => c.content),
      ...dbCatalogChunks,
      ...(mediaCtx.chunk ? [mediaCtx.chunk] : []),
    ];

    const hasHistory = Boolean(params.history && params.history.length > 0);
    const llmRes = await this.llmAdapter.generate({
      tenantId: params.tenantId,
      modelName: config?.modelName ?? 'gemini-3.5-flash-lite',
      systemPrompt: this.buildEffectiveSystemPrompt(
        config,
        `Anda adalah ${params.botRole} yang ramah dan membantu.`,
        matchedRule?.attitudePrompt,
        hasHistory,
      ),
      userMessage: params.message,
      contextChunks,
      chatHistory: params.history,
      tools: mediaCtx.tool ? [mediaCtx.tool] : undefined,
      apiKeyOverride,
    });

    const attachments: Array<{
      id: string;
      title: string;
      mediaType: string;
      fileName: string;
      fallbackUrl: string | null;
    }> = [];
    let replyText = llmRes.text;
    const aiRecommendedHandover = replyText.includes('[HANDOVER_RECOMMENDED]');
    if (aiRecommendedHandover) {
      replyText = replyText.replace(/\[HANDOVER_RECOMMENDED\]/g, '').trim();
    }

    for (const call of llmRes.toolCalls) {
      if (call.name === 'send_library_media') {
        const mediaId = String(call.args.mediaId ?? '');
        const item = mediaItems.find((m) => m.id === mediaId) ?? mediaItems[0];
        if (item) {
          attachments.push({
            id: item.id,
            title: item.title,
            mediaType: item.mediaType,
            fileName: item.fileName,
            fallbackUrl: item.fallbackUrl,
          });
          if (!replyText) {
            const caption = String(
              call.args.caption ?? `Ini kak, saya kirimkan ${item.title} ya`,
            );
            replyText = item.fallbackUrl
              ? `${caption}\n\nKalau ingin lihat lebih lengkap, bisa cek di: ${item.fallbackUrl}`
              : caption;
          }
        }
      }
    }

    return {
      botRole: params.botRole,
      reply: replyText,
      attachments,
      ragMatches: ragChunks,
      tokensUsed: llmRes.totalTokens,
      sandboxMeta: {
        triggeredRule: matchedRule ? `intent:${matchedRule.intentName}` : 'ai_llm',
        matchedIntent: matchedRule?.intentName ?? null,
        isOutsideHours,
        wouldTriggerHandover: keywordHandover || aiRecommendedHandover,
        strictGroundingActive,
        maxTokensPerSession,
        sessionTimeoutMinutes,
      },
    };
  }
  private async executeBot(params: {
    tenantId: string;
    botRole: string;
    conversationId: string;
    contactId: string;
    channelId: string;
    phone: string;
    userText: string;
    actionId?: string;
    attitudeOverride?: string;
  }): Promise<{ handledBy: string; skippedLlm: boolean; replyText?: string }> {
    const config = await this.getBotConfig(params.tenantId, params.botRole);
    if (config && !config.isActive) {
      return { handledBy: params.botRole, skippedLlm: true };
    }

    const ragChunks = await this.ragSearchService.search({
      tenantId: params.tenantId,
      botRole: params.botRole,
      query: params.userText,
    });

    const dbCatalogChunks = await this.productDbConnector.queryCatalogForBot(
      params.tenantId,
      params.botRole,
      params.userText,
    );

    const tools: LlmToolDefinition[] = [
      {
        name: 'resolve_or_update_ticket',
        description:
          'Ubah status tiket percakapan (open/pending/resolved) dan simpan ringkasan internal saat masalah selesai atau perlu tindak lanjut.',
        parameters: {
          type: 'object',
          properties: {
            ticketStatus: { type: 'string', enum: ['open', 'pending', 'resolved'] },
            summaryNote: { type: 'string' },
          },
          required: ['ticketStatus'],
        },
      },
      {
        name: 'schedule_appointment',
        description:
          'Jadwalkan janji temu, demo produk, atau follow-up khusus sesuai permintaan pelanggan.',
        parameters: {
          type: 'object',
          properties: {
            topic: { type: 'string' },
            scheduledAtIso: {
              type: 'string',
              description: 'Format ISO 8601 (misal: 2026-12-19T10:00:00+07:00)',
            },
            notes: { type: 'string' },
          },
          required: ['topic', 'scheduledAtIso'],
        },
      },
      ...(params.botRole === BotRole.BOT_SALES
        ? [
            {
              name: 'create_or_update_deal',
              description: 'Buat atau perbarui data prospek di Sales Pipeline',
              parameters: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  stage: { type: 'string' },
                  valueAmount: { type: 'number' },
                },
                required: ['title'],
              },
            },
            {
              name: 'record_customer_order',
              description:
                'Catat pesanan atau pengajuan pembelian pelanggan secara resmi ke Order Commerce, Sales Pipeline, dan Catatan Internal. Gunakan saat pelanggan meminta dicatat manual atau butuh persetujuan harga khusus pengelola.',
              parameters: {
                type: 'object',
                properties: {
                  productName: { type: 'string' },
                  qty: { type: 'number' },
                  unitPrice: { type: 'number' },
                  notes: { type: 'string' },
                  needsManagerApproval: { type: 'boolean' },
                },
                required: ['productName', 'qty'],
              },
            },
            {
              name: 'start_order_whatsapp_flow',
              description:
                'Geser percakapan ke Formulir WhatsApp Flow resmi untuk melengkapi data pemesanan standar (nama, alamat, jumlah, dll) setelah membahas katalog. JANGAN dipanggil jika pelanggan meminta hal khusus di luar formulir (diskon grosir, nego harga, custom order, atau produk tidak tersedia di opsi flow).',
              parameters: {
                type: 'object',
                properties: {
                  productName: { type: 'string' },
                  qty: { type: 'number' },
                  notes: { type: 'string' },
                  hasCustomRequest: { type: 'boolean' },
                },
              },
            },
          ]
        : []),
      {
        name: 'check_order_status',
        description:
          'Cek daftar pesanan terbaru milik pelanggan ini (kode order, produk, jumlah, status pesanan & pembayaran). Gunakan saat pelanggan menanyakan status pesanannya.',
        parameters: {
          type: 'object',
          properties: {},
        },
      },
      {
        name: 'request_human_handover',
        description:
          'Serahkan atau eskalasikan percakapan ke Admin/Tim Pengelola jika butuh keputusan khusus (misal diskon grosir, nego harga, komplain berat, atau permintaan di luar wewenang bot)',
        parameters: {
          type: 'object',
          properties: { reason: { type: 'string' } },
          required: ['reason'],
        },
      },
    ];

    const apiKeyOverride = config?.encryptedApiKeys
      ? this.cryptoService.decrypt(config.encryptedApiKeys)
      : undefined;

    // Load recent 10 messages & persisted conversation memory for consistency
    const { recentRows, savedMemory } = await this.databaseService.runInTenantTransaction(
      params.tenantId,
      async (tx) => {
        const [rows, [contactRow]] = await Promise.all([
          tx
            .select({
              direction: messages.direction,
              content: messages.content,
            })
            .from(messages)
            .where(eq(messages.conversationId, params.conversationId))
            .orderBy(desc(messages.createdAt))
            .limit(10),
          tx
            .select({ metadata: contacts.metadata })
            .from(contacts)
            .where(eq(contacts.id, params.contactId))
            .limit(1),
        ]);
        const meta = (contactRow?.metadata ?? {}) as Record<string, unknown>;
        return {
          recentRows: rows,
          savedMemory: typeof meta.conversationMemory === 'string' ? meta.conversationMemory : '',
        };
      },
    );

    const chronological = recentRows.reverse();
    // Exclude only the just-saved current inbound message at the tail
    const priorRows =
      chronological.length > 0 &&
      chronological[chronological.length - 1]?.direction === MessageDirection.INBOUND &&
      chronological[chronological.length - 1]?.content === params.userText
        ? chronological.slice(0, -1)
        : chronological;

    const chatHistory = priorRows
      .filter((r) => Boolean(r.content))
      .map((r) => ({
        role: (r.direction === MessageDirection.INBOUND ? 'user' : 'model') as 'user' | 'model',
        text: r.content!,
      }));

    const combinedPrompt = this.buildEffectiveSystemPrompt(
      config,
      'Anda adalah asisten WhatsApp bisnis yang ramah, singkat, dan menggunakan Bahasa Indonesia.',
      params.attitudeOverride,
      chatHistory.length > 0,
    );

    const mediaItems = await this.getBotMediaItems(params.tenantId, params.botRole);
    const mediaCtx = this.buildMediaLibraryContext(mediaItems);
    if (mediaCtx.tool) {
      tools.push(mediaCtx.tool);
    }

    const purpose =
      params.botRole === BotRole.BOT_SALES
        ? RoutingPurpose.SALES_CONVERSATION
        : RoutingPurpose.CS_SUPPORT;

    const normalizedQuery = params.userText.trim().toLowerCase().replace(/\s+/g, ' ');
    const canUseFaqCache =
      chatHistory.length === 0 &&
      !params.actionId &&
      normalizedQuery.length >= 4 &&
      normalizedQuery.length <= 140;

    let faqCacheKey: string | null = null;
    if (canUseFaqCache) {
      const ver = (await this.redisService.client.get(`faq_ver:${params.tenantId}`)) || '1';
      const queryHash = createHash('sha256').update(normalizedQuery).digest('hex').slice(0, 24);
      faqCacheKey = `faq_cache:${params.tenantId}:${params.botRole}:v${ver}:${queryHash}`;
      const cachedReply = await this.redisService.client.get(faqCacheKey);
      if (cachedReply) {
        await this.sendAndSaveBotReply(
          params.tenantId,
          params.conversationId,
          params.channelId,
          params.phone,
          params.botRole,
          purpose,
          cachedReply,
        );
        return { handledBy: params.botRole, skippedLlm: true, replyText: cachedReply };
      }
    }

    const [tenantProfileRow] = await this.databaseService.db
      .select({ name: tenants.name, quotas: tenants.quotas })
      .from(tenants)
      .where(eq(tenants.id, params.tenantId))
      .limit(1);

    // Fast-path: sapaan pembuka singkat tanpa konteks sebelumnya (hemat token & respons instan)
    if (
      chatHistory.length === 0 &&
      !params.actionId &&
      /^(halo|hai|hi|ass?alam[a-z\s]*|selamat\s+(pagi|siang|sore|malam)|pagi|siang|sore|malam|permisi|p)\W*$/i.test(
        params.userText.trim(),
      )
    ) {
      const botLabel = config?.displayName || 'Asisten';
      const companyLabel = tenantProfileRow?.name || 'kami';
      const isSalam = /^ass?alam/i.test(params.userText.trim());
      const greetingText = isSalam
        ? `Wa'alaikumussalam warahmatullahi wabarakatuh Kak 😊 Saya *${botLabel}* dari *${companyLabel}*. Ada yang bisa saya bantu hari ini?`
        : `Halo Kak! 😊 Saya *${botLabel}* dari *${companyLabel}*. Ada yang bisa saya bantu hari ini?`;
      await this.sendAndSaveBotReply(
        params.tenantId,
        params.conversationId,
        params.channelId,
        params.phone,
        params.botRole,
        purpose,
        greetingText,
      );
      return { handledBy: params.botRole, skippedLlm: true, replyText: greetingText };
    }

    const tQuotas = (tenantProfileRow?.quotas as unknown as Record<string, unknown>) ?? {};
    const botToolsCfg = (config?.toolsConfig as Record<string, unknown> | undefined) ?? {};
    const botPicName =
      typeof botToolsCfg.picName === 'string' && botToolsCfg.picName.trim()
        ? botToolsCfg.picName.trim()
        : config?.displayName || 'Tim Sales / Admin';
    const rawSalesPhone =
      (typeof botToolsCfg.picWaPhone === 'string' && botToolsCfg.picWaPhone.trim()) ||
      (typeof tQuotas.salesWaPhone === 'string' && tQuotas.salesWaPhone.trim()) ||
      (typeof tQuotas.companyPhone === 'string' && tQuotas.companyPhone.trim()) ||
      (typeof tQuotas.escalationWaPhone === 'string' && tQuotas.escalationWaPhone.trim()) ||
      '';
    const normalizedSalesWa = rawSalesPhone
      .replace(/\D/g, '')
      .replace(/^0/, '62');
    const companyContactChunk = [
      `Informasi Kontak Resmi Perusahaan (${tenantProfileRow?.name || 'Perusahaan Kami'}):`,
      normalizedSalesWa
        ? `- Nomor WhatsApp PIC / ${botPicName}: +${normalizedSalesWa} (link: https://wa.me/${normalizedSalesWa}). Jika pelanggan meminta nomor WhatsApp sales/HC/marketing/admin langsung, WAJIB berikan nomor dan link wa.me tersebut.`
        : '- Nomor WhatsApp PIC langsung belum diatur; gunakan tool request_human_handover jika pelanggan minta disambungkan ke admin.',
      typeof tQuotas.companyPhone === 'string' && tQuotas.companyPhone
        ? `- Telepon / CS Kantor: ${tQuotas.companyPhone}`
        : '',
      typeof tQuotas.companyWebsite === 'string' && tQuotas.companyWebsite
        ? `- Website: ${tQuotas.companyWebsite}`
        : '',
      typeof tQuotas.companyAddress === 'string' && tQuotas.companyAddress
        ? `- Alamat: ${tQuotas.companyAddress}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const preferredFlowId =
      typeof botToolsCfg.preferredFlowId === 'string' && botToolsCfg.preferredFlowId.trim()
        ? botToolsCfg.preferredFlowId.trim()
        : null;

    const activeOrderFlow =
      params.botRole === BotRole.BOT_SALES
        ? await this.flowRunner.findActiveOrderFlow(params.tenantId, preferredFlowId)
        : null;

    const flowStepsSummary = activeOrderFlow?.steps?.length
      ? activeOrderFlow.steps
          .map(
            (s) =>
              `${s.label}${s.fieldType === 'select' && s.options?.length ? ` [opsi: ${s.options.join(', ')}]` : ''}`,
          )
          .join(' -> ')
      : '';

    const [advisorEnrichment, effectiveWithDirective] = await Promise.all([
      this.aiAdvisorService
        ? this.aiAdvisorService.getPromptEnrichmentForBots(params.tenantId).catch(() => '')
        : Promise.resolve(''),
      this.buildPromptWithDailyDirective(params.tenantId, params.botRole, combinedPrompt).then(
        (promptWithDir) =>
          this.buildPromptWithPartnerOffer(
            params.tenantId,
            params.botRole,
            params.contactId,
            promptWithDir,
          ),
      ),
    ]);

    // Tahap 2D: Session AI token cap & natural composing presence before calling LLM
    const sessionTokenCap = Math.min(
      Math.max(Number(botToolsCfg.maxTokensPerSession ?? 15000) || 15000, 1000),
      200000,
    );
    const sessionTtlMinutes = Math.min(
      Math.max(Number(botToolsCfg.sessionTimeoutMinutes ?? 30) || 30, 5),
      240,
    );
    if (this.botSessionService) {
      const activeSess = await this.botSessionService
        .getOrCreateSession({
          tenantId: params.tenantId,
          conversationId: params.conversationId,
          contactId: params.contactId,
          botRole: params.botRole,
          ttlMinutes: sessionTtlMinutes,
        })
        .catch(() => null);

      if (activeSess && activeSess.tokensUsed >= sessionTokenCap) {
        const capFallback =
          'Terima kasih atas kesabaran Kakak. Agar pertanyaan lanjutan dapat ditangani lebih akurat tanpa batas sesi AI, kami sambungkan ke Admin/CS kami ya.';
        const allowAutoHo = botToolsCfg.autoHandover !== false;
        if (allowAutoHo) {
          await this.handoverService.requestHandover({
            tenantId: params.tenantId,
            conversationId: params.conversationId,
            phone: params.phone,
            channelId: params.channelId,
            contactId: params.contactId,
            reason: `Batas token AI per sesi tercapai (${activeSess.tokensUsed}/${sessionTokenCap})`,
            notifyCustomer: false,
            botRole: params.botRole,
          });
        }
        await this.sendAndSaveBotReply(
          params.tenantId,
          params.conversationId,
          params.channelId,
          params.phone,
          params.botRole,
          purpose,
          capFallback,
          undefined,
          { preserveHandler: allowAutoHo },
        );
        return {
          handledBy: allowAutoHo ? ActiveHandler.HUMAN : params.botRole,
          skippedLlm: true,
          replyText: capFallback,
        };
      }
    }

    const typingChannel = await this.databaseService.runInTenantTransaction(
      params.tenantId,
      async (tx) => {
        const [ch] = await tx
          .select({ engineType: waChannels.engineType, instanceName: waChannels.instanceName })
          .from(waChannels)
          .where(eq(waChannels.id, params.channelId))
          .limit(1);
        return ch;
      },
    );
    if (
      typingChannel?.instanceName &&
      typingChannel.engineType !== 'TELEGRAM' &&
      typingChannel.engineType !== 'WEB_CHAT'
    ) {
      await this.evolutionApiClient.sendPresence(typingChannel.instanceName, params.phone, {
        presence: 'composing',
        delayMs: 2500,
      });
    }

    const llmRes = await this.llmAdapter.generate({
      tenantId: params.tenantId,
      modelName: config?.modelName ?? 'gemini-3.5-flash-lite',
      systemPrompt: effectiveWithDirective,
      userMessage: params.userText,
      contextChunks: [
        companyContactChunk,
        ...(advisorEnrichment ? [advisorEnrichment] : []),
        ...(activeOrderFlow
          ? [
              `Alur Order WhatsApp Flow (${activeOrderFlow.name}): Langkah formulir: ${flowStepsSummary || 'Formulir standar'}. Panggil start_order_whatsapp_flow HANYA JIKA pesanan pelanggan standar dan sesuai langkah/opsi formulir tersebut. JIKA pelanggan meminta hal di luar formulir (misal nego harga/diskon grosir, custom order/cetak nama, syarat pembayaran khusus, atau produk tidak ada di opsi formulir), JANGAN pindah ke Flow — gunakan record_customer_order (set needsManagerApproval: true jika butuh persetujuan pengelola) atau request_human_handover.`,
            ]
          : []),
        ...(savedMemory
          ? [
              `Memori Konsistensi Percakapan Sebelumnya (WAJIB konsisten dengan fakta/kesepakatan ini):\n${savedMemory}`,
            ]
          : []),
        ...ragChunks.map((c) => c.content),
        ...dbCatalogChunks,
        ...(mediaCtx.chunk ? [mediaCtx.chunk] : []),
      ],
      chatHistory,
      tools: tools.length > 0 ? tools : undefined,
      apiKeyOverride,
    });

    if (this.botSessionService && (llmRes.totalTokens ?? 0) > 0) {
      await this.botSessionService
        .updateSession({
          tenantId: params.tenantId,
          conversationId: params.conversationId,
          contactId: params.contactId,
          botRole: params.botRole,
          tokensIncrement: llmRes.totalTokens,
          ttlMinutes: sessionTtlMinutes,
        })
        .catch(() => null);
    }

    if (
      faqCacheKey &&
      llmRes.text &&
      !llmRes.text.includes('[HANDOVER_RECOMMENDED]') &&
      llmRes.toolCalls.length === 0
    ) {
      await this.redisService.client.set(faqCacheKey, llmRes.text, 'EX', 21600);
    }

    let sentMediaViaTool = false;

    // Execute tool calls if any
    for (const call of llmRes.toolCalls) {
      if (call.name === 'create_or_update_deal') {
        await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
          await tx.insert(salesDeals).values({
            tenantId: params.tenantId,
            contactId: params.contactId,
            title: String(call.args.title ?? 'Prospek WhatsApp'),
            stage: String(call.args.stage ?? 'qualified'),
            valueAmount: Number(call.args.valueAmount ?? 0),
          });
        });
      } else if (call.name === 'record_customer_order') {
        const productName = String(call.args.productName ?? 'Produk').trim();
        const qty = Math.max(1, Number(call.args.qty ?? 1) || 1);
        const unitPrice = Math.max(0, Number(call.args.unitPrice ?? 0) || 0);
        const totalAmount = Math.round(qty * unitPrice);
        const notes = String(call.args.notes ?? '').trim();
        const needsManagerApproval = Boolean(call.args.needsManagerApproval);
        let orderCode = `ORD-${Date.now().toString().slice(-6)}`;
        let isUpdatedOrder = false;

        await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
          const [contactRow] = await tx
            .select({ name: contacts.name, phone: contacts.phone })
            .from(contacts)
            .where(eq(contacts.id, params.contactId))
            .limit(1);

          const [convRow] = await tx
            .select({ internalNotes: conversations.internalNotes })
            .from(conversations)
            .where(eq(conversations.id, params.conversationId))
            .limit(1);

          const [existingPendingOrder] = await tx
            .select({ id: commerceOrders.id, orderCode: commerceOrders.orderCode })
            .from(commerceOrders)
            .where(
              and(
                eq(commerceOrders.contactId, params.contactId),
                eq(commerceOrders.orderStatus, 'pending'),
              ),
            )
            .orderBy(desc(commerceOrders.createdAt))
            .limit(1);

          if (existingPendingOrder) {
            orderCode = existingPendingOrder.orderCode;
            isUpdatedOrder = true;
            await tx
              .update(commerceOrders)
              .set({
                items: [{ name: productName, qty, price: unitPrice }],
                totalAmount,
                notes:
                  notes ||
                  (needsManagerApproval ? 'Menunggu persetujuan harga khusus pengelola' : null),
                updatedAt: new Date(),
              })
              .where(eq(commerceOrders.id, existingPendingOrder.id));
          } else {
            await tx.insert(commerceOrders).values({
              tenantId: params.tenantId,
              orderCode,
              contactId: params.contactId,
              customerName: contactRow?.name || null,
              customerPhone: contactRow?.phone || params.phone,
              items: [{ name: productName, qty, price: unitPrice }],
              totalAmount,
              paymentStatus: 'unpaid',
              orderStatus: 'pending',
              notes:
                notes || (needsManagerApproval ? 'Menunggu persetujuan harga khusus pengelola' : null),
            });
          }

          await tx.insert(salesDeals).values({
            tenantId: params.tenantId,
            contactId: params.contactId,
            title: `${productName} (${qty} pcs) - ${orderCode}`,
            stage: needsManagerApproval ? 'negotiation' : 'qualified',
            valueAmount: totalAmount,
            notes: notes || undefined,
          });

          const nextNotes = [
            ...(convRow?.internalNotes ?? []),
            {
              id: randomUUID(),
              authorName: `AI Agent (${params.botRole})`,
              text: `${isUpdatedOrder ? '🔄' : '📦'} Order ${orderCode} ${isUpdatedOrder ? 'diperbarui' : 'dicatat'}: ${productName} x${qty}${unitPrice ? ` (@ Rp ${unitPrice.toLocaleString('id-ID')})` : ''}${notes ? ` — ${notes}` : ''}`,
              createdAt: new Date().toISOString(),
            },
          ];

          await tx
            .update(conversations)
            .set({ internalNotes: nextNotes, updatedAt: new Date() })
            .where(eq(conversations.id, params.conversationId));
        });

        if (needsManagerApproval) {
          await this.handoverService.requestHandover({
            tenantId: params.tenantId,
            conversationId: params.conversationId,
            phone: params.phone,
            channelId: params.channelId,
            reason: `Order ${orderCode}: ${productName} (${qty} pcs) butuh persetujuan pengelola${notes ? ` (${notes})` : ''}`,
            notifyCustomer: false,
            botRole: params.botRole,
          });
        }

        if (!llmRes.text) {
          await this.sendAndSaveBotReply(
            params.tenantId,
            params.conversationId,
            params.channelId,
            params.phone,
            params.botRole,
            purpose,
            `Baik Kak, pesanan ${productName} sebanyak ${qty} pcs sudah kami catat dengan nomor ${orderCode}. Tim kami akan segera menindaklanjuti ya 😊`,
          );
          sentMediaViaTool = true;
        }
      } else if (call.name === 'start_order_whatsapp_flow') {
        const notesStr = call.args.notes ? String(call.args.notes) : '';
        const hasCustom =
          Boolean(call.args.hasCustomRequest) ||
          /(diskon|grosir|nego|potongan|custom|khusus|sablon|emboss|termin|tempo|cicil)/i.test(
            `${notesStr} ${params.userText}`,
          );

        if (!hasCustom) {
          const chRow = await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
            const [ch] = await tx
              .select({ engineType: waChannels.engineType, instanceName: waChannels.instanceName })
              .from(waChannels)
              .where(eq(waChannels.id, params.channelId))
              .limit(1);
            return ch;
          });

          const flowResult = await this.flowRunner.startOrderFlowFromBot({
            tenantId: params.tenantId,
            contactId: params.contactId,
            conversationId: params.conversationId,
            engineType: chRow?.engineType,
            ttlMinutes: sessionTtlMinutes,
            preferredFlowId,
            prefill: {
              productName: call.args.productName ? String(call.args.productName) : undefined,
              qty: call.args.qty ? Number(call.args.qty) : undefined,
              notes: notesStr || undefined,
            },
          });

          if (flowResult.handled) {
            if (flowResult.nativeFlow && chRow?.instanceName) {
              if (await this.isConversationHumanPaused(params.tenantId, params.conversationId)) {
                return { handledBy: ActiveHandler.HUMAN, skippedLlm: false };
              }
              try {
                await this.evolutionApiClient.sendNativeFlow(
                  chRow.instanceName,
                  params.phone,
                  flowResult.nativeFlow,
                );
                await this.markSystemOutboundMarker(params.tenantId, params.channelId, params.phone);
              } catch {
                // Non-fatal in offline/test mode
              }
              const flowIntro = `📋 ${flowResult.nativeFlow.headerText}\n${flowResult.nativeFlow.bodyText}`;
              await this.sendAndSaveBotReply(
                params.tenantId,
                params.conversationId,
                params.channelId,
                params.phone,
                'wa_flow',
                purpose,
                flowIntro,
              );
              return { handledBy: 'wa_flow', skippedLlm: false, replyText: flowIntro };
            }

            if (
              flowResult.interactiveButtons &&
              flowResult.interactiveButtons.buttons.length > 0 &&
              chRow?.engineType !== 'TELEGRAM' &&
              chRow?.engineType !== 'WEB_CHAT'
            ) {
              if (await this.isConversationHumanPaused(params.tenantId, params.conversationId)) {
                return { handledBy: ActiveHandler.HUMAN, skippedLlm: false };
              }
              try {
                await this.channelRouter.sendMessage({
                  tenantId: params.tenantId,
                  purpose,
                  recipientPhone: params.phone,
                  preferredChannelId: params.channelId,
                  text: flowResult.interactiveButtons.bodyText,
                  ctas: flowResult.interactiveButtons.buttons.map((b) => ({
                    type: 'quick_reply' as const,
                    id: b.id,
                    label: b.title,
                  })),
                  ctaFallbackMode: 'NUMBERED_TEXT',
                });
                const savedBtn = await this.databaseService.runInTenantTransaction(
                  params.tenantId,
                  async (tx) => {
                    const [msg] = await tx
                      .insert(messages)
                      .values({
                        tenantId: params.tenantId,
                        conversationId: params.conversationId,
                        channelId: params.channelId,
                        direction: MessageDirection.OUTBOUND,
                        senderType: 'wa_flow',
                        content: flowResult.replyText || flowResult.interactiveButtons!.bodyText,
                      })
                      .returning();
                    await tx
                      .update(conversations)
                      .set({ lastMessageAt: new Date(), updatedAt: new Date() })
                      .where(eq(conversations.id, params.conversationId));
                    return msg;
                  },
                );
                this.inboxGateway.emitToTenant(params.tenantId, 'message:new', {
                  conversationId: params.conversationId,
                  message: savedBtn,
                });
                return { handledBy: 'wa_flow', skippedLlm: false, replyText: flowResult.replyText };
              } catch {
                // Fall through to plain text reply
              }
            }

            if (
              flowResult.interactiveList &&
              chRow?.instanceName &&
              chRow.engineType !== 'TELEGRAM' &&
              chRow.engineType !== 'WEB_CHAT'
            ) {
              if (await this.isConversationHumanPaused(params.tenantId, params.conversationId)) {
                return { handledBy: ActiveHandler.HUMAN, skippedLlm: false };
              }
              try {
                const sendRes = await this.evolutionApiClient.sendList(
                  chRow.instanceName,
                  params.phone,
                  flowResult.interactiveList,
                );
                await this.markSystemOutboundMarker(
                  params.tenantId,
                  params.channelId,
                  params.phone,
                  sendRes?.messageId,
                );
                const savedList = await this.databaseService.runInTenantTransaction(
                  params.tenantId,
                  async (tx) => {
                    const [msg] = await tx
                      .insert(messages)
                      .values({
                        tenantId: params.tenantId,
                        conversationId: params.conversationId,
                        channelId: params.channelId,
                        direction: MessageDirection.OUTBOUND,
                        senderType: 'wa_flow',
                        content: flowResult.replyText || flowResult.interactiveList!.description,
                      })
                      .returning();
                    await tx
                      .update(conversations)
                      .set({ lastMessageAt: new Date(), updatedAt: new Date() })
                      .where(eq(conversations.id, params.conversationId));
                    return msg;
                  },
                );
                this.inboxGateway.emitToTenant(params.tenantId, 'message:new', {
                  conversationId: params.conversationId,
                  message: savedList,
                });
                return { handledBy: 'wa_flow', skippedLlm: false, replyText: flowResult.replyText };
              } catch {
                // Fall through to plain text reply
              }
            }

            if (flowResult.replyText) {
              await this.sendAndSaveBotReply(
                params.tenantId,
                params.conversationId,
                params.channelId,
                params.phone,
                'wa_flow',
                purpose,
                flowResult.replyText,
              );
              return { handledBy: 'wa_flow', skippedLlm: false, replyText: flowResult.replyText };
            }
          }
        }
      } else if (call.name === 'send_library_media') {
        const mediaId = String(call.args.mediaId ?? '');
        const item = mediaItems.find((m) => m.id === mediaId) ?? mediaItems[0];
        const loadedMedia =
          item && this.storageService
            ? await this.storageService.readMedia(item.filePath)
            : null;
        if (item && loadedMedia) {
          const base64 = loadedMedia.buffer.toString('base64');
          const baseCaption = String(
            call.args.caption || llmRes.text || `Ini kak, saya kirimkan ${item.title} ya 😊`,
          );
          const fullCaption = item.fallbackUrl
            ? `${baseCaption}\n\nKalau ingin lihat lebih lengkap, bisa cek di: ${item.fallbackUrl}`
            : baseCaption;

          await this.sendAndSaveBotReply(
            params.tenantId,
            params.conversationId,
            params.channelId,
            params.phone,
            params.botRole,
            purpose,
            fullCaption,
            {
              base64,
              mimeType: item.mimeType,
              fileName: item.fileName,
              mediaType: item.mediaType === 'image' ? 'image' : 'document',
            },
          );
          sentMediaViaTool = true;
        }
      } else if (call.name === 'resolve_or_update_ticket') {
        const nextTicketStatus = (['open', 'pending', 'resolved'].includes(
          String(call.args.ticketStatus ?? ''),
        )
          ? String(call.args.ticketStatus)
          : 'resolved') as 'open' | 'pending' | 'resolved';
        const summaryNote = call.args.summaryNote ? String(call.args.summaryNote) : '';
        await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
          const [conv] = await tx
            .select({ internalNotes: conversations.internalNotes })
            .from(conversations)
            .where(eq(conversations.id, params.conversationId))
            .limit(1);
          const nextNotes = summaryNote
            ? [
                ...(conv?.internalNotes ?? []),
                {
                  id: randomUUID(),
                  authorName: `AI Agent (${params.botRole})`,
                  text: `[Tiket ${nextTicketStatus.toUpperCase()}] ${summaryNote}`,
                  createdAt: new Date().toISOString(),
                },
              ]
            : conv?.internalNotes;
          await tx
            .update(conversations)
            .set({
              ticketStatus: nextTicketStatus,
              status: nextTicketStatus === 'resolved' ? 'closed' : 'open',
              ...(nextNotes ? { internalNotes: nextNotes } : {}),
              updatedAt: new Date(),
            })
            .where(eq(conversations.id, params.conversationId));
        });
      } else if (call.name === 'schedule_appointment') {
        const topic = String(call.args.topic ?? 'Jadwal Konsultasi / Demo');
        const parsedDate = new Date(String(call.args.scheduledAtIso ?? ''));
        const dueAt = Number.isNaN(parsedDate.getTime())
          ? new Date(Date.now() + 24 * 60 * 60 * 1000)
          : parsedDate;
        const notes = call.args.notes ? ` — ${String(call.args.notes)}` : '';
        await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
          const [conv] = await tx
            .select({ internalNotes: conversations.internalNotes })
            .from(conversations)
            .where(eq(conversations.id, params.conversationId))
            .limit(1);
          const nextNotes = [
            ...(conv?.internalNotes ?? []),
            {
              id: randomUUID(),
              authorName: `AI Agent (${params.botRole})`,
              text: `[Appointment Dijadwalkan] ${topic} (${dueAt.toLocaleString('id-ID')})${notes}`,
              createdAt: new Date().toISOString(),
            },
          ];
          await tx
            .update(conversations)
            .set({
              followUpDueAt: dueAt,
              followUpStatus: 'pending',
              buyingIntentTopic: topic,
              internalNotes: nextNotes,
              updatedAt: new Date(),
            })
            .where(eq(conversations.id, params.conversationId));
        });
      } else if (call.name === 'check_order_status') {
        const recentOrders = await this.databaseService.runInTenantTransaction(
          params.tenantId,
          async (tx) =>
            tx
              .select({
                orderCode: commerceOrders.orderCode,
                items: commerceOrders.items,
                totalAmount: commerceOrders.totalAmount,
                orderStatus: commerceOrders.orderStatus,
                paymentStatus: commerceOrders.paymentStatus,
                notes: commerceOrders.notes,
              })
              .from(commerceOrders)
              .where(eq(commerceOrders.contactId, params.contactId))
              .orderBy(desc(commerceOrders.createdAt))
              .limit(3),
        );

        const statusReply =
          recentOrders.length === 0
            ? 'Saat ini belum ada pesanan yang tercatat atas nomor Kakak. Jika ingin memesan, silakan beri tahu produk dan jumlahnya ya 😊'
            : `Berikut status pesanan terbaru Kakak:\n\n${recentOrders
                .map((o) => {
                  const itemsSummary = (o.items ?? [])
                    .map((it) => `${it.name} (${it.qty} pcs)`)
                    .join(', ');
                  return `• *${o.orderCode}* — ${itemsSummary || 'Pesanan'}\n  Status: *${o.orderStatus}* | Pembayaran: *${o.paymentStatus}*${o.totalAmount ? ` | Total: Rp ${o.totalAmount.toLocaleString('id-ID')}` : ''}`;
                })
                .join('\n\n')}`;

        await this.sendAndSaveBotReply(
          params.tenantId,
          params.conversationId,
          params.channelId,
          params.phone,
          params.botRole,
          purpose,
          statusReply,
        );
        sentMediaViaTool = true;
      } else if (call.name === 'request_human_handover') {
        await this.handoverService.requestHandover({
          tenantId: params.tenantId,
          conversationId: params.conversationId,
          phone: params.phone,
          channelId: params.channelId,
          reason: String(call.args.reason ?? 'Diminta oleh AI Bot'),
          botRole: params.botRole,
        });
        return { handledBy: ActiveHandler.HUMAN, skippedLlm: false };
      }
    }

    // Bot Marketing: auto-tag & increment lead score
    if (params.botRole === BotRole.BOT_MARKETING) {
      await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
        await tx
          .update(contacts)
          .set({
            leadScore: sql`${contacts.leadScore} + 10`,
            tags: params.actionId
              ? sql`array_append(contacts.tags, ${`cta:${params.actionId}`})`
              : contacts.tags,
            updatedAt: new Date(),
          })
          .where(eq(contacts.id, params.contactId));
      });
    }

    const aiRecommendedHandover = Boolean(
      llmRes.text && llmRes.text.includes('[HANDOVER_RECOMMENDED]'),
    );
    const cleanedLlmText = (llmRes.text ?? '')
      .replace(/\[HANDOVER_RECOMMENDED\]/g, '')
      .trim();
    const finalReplyText =
      aiRecommendedHandover && !cleanedLlmText
        ? 'Mohon tunggu sebentar Kak, percakapan ini kami sambungkan ke Admin/CS kami agar dibantu lebih lanjut.'
        : cleanedLlmText;

    if (finalReplyText && !sentMediaViaTool) {
      await this.sendAndSaveBotReply(
        params.tenantId,
        params.conversationId,
        params.channelId,
        params.phone,
        params.botRole,
        purpose,
        finalReplyText,
        undefined,
        { skipTypingDelay: true },
      );

      const needsCoordHandover =
        /(koordinasi(?:kan)?|tanyakan\s+(?:terlebih\s+dahulu\s+)?(?:dengan|ke)\s+(?:tim|pengelola|admin|manajemen)|cek\s+ke\s+(?:tim|pengelola|admin)|mohon\s+izin\s+sebentar.*(?:tim|pengelola|admin))/i.test(
          finalReplyText,
        );
      const shouldAiHandover =
        aiRecommendedHandover && botToolsCfg.autoHandover !== false;

      if (needsCoordHandover || shouldAiHandover) {
        await this.handoverService.requestHandover({
          tenantId: params.tenantId,
          conversationId: params.conversationId,
          phone: params.phone,
          channelId: params.channelId,
          contactId: params.contactId,
          reason: shouldAiHandover
            ? `Fallback AI / keyakinan rendah terkait: "${params.userText.slice(0, 140)}"`
            : `Butuh koordinasi pengelola terkait: "${params.userText.slice(0, 140)}"`,
          notifyCustomer: false,
          botRole: params.botRole,
        });
        return { handledBy: ActiveHandler.HUMAN, skippedLlm: false, replyText: finalReplyText };
      }
    }

    if (finalReplyText && chatHistory.length >= 2) {
      void this.updateConversationMemoryAsync({
        tenantId: params.tenantId,
        contactId: params.contactId,
        modelName: config?.modelName ?? 'gemini-3.5-flash-lite',
        apiKeyOverride,
        previousMemory: savedMemory,
        chatHistory,
        latestUserText: params.userText,
        latestBotReply: finalReplyText,
      });
    }

    return { handledBy: params.botRole, skippedLlm: false, replyText: finalReplyText };
  }
  async relayManagerAnswerViaBot(params: {
    tenantId: string;
    conversationId: string;
    managerNote: string;
    managerName: string;
    botRole?: ActiveHandler;
  }): Promise<{ ok: boolean; replyText: string; botRole: ActiveHandler }> {
    const convData = await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
      const [conv] = await tx
        .select({
          id: conversations.id,
          channelId: conversations.channelId,
          contactId: conversations.contactId,
          activeHandler: conversations.activeHandler,
          internalNotes: conversations.internalNotes,
        })
        .from(conversations)
        .where(eq(conversations.id, params.conversationId))
        .limit(1);

      if (!conv) return null;

      const [contact] = await tx
        .select({ phone: contacts.phone, name: contacts.name })
        .from(contacts)
        .where(eq(contacts.id, conv.contactId))
        .limit(1);

      const recentRows = await tx
        .select({
          direction: messages.direction,
          content: messages.content,
          senderType: messages.senderType,
        })
        .from(messages)
        .where(eq(messages.conversationId, conv.id))
        .orderBy(desc(messages.createdAt))
        .limit(10);

      return { conv, contact, recentRows };
    });

    if (!convData?.conv || !convData.contact) {
      throw new Error('Percakapan atau kontak tidak ditemukan.');
    }

    const { conv, contact, recentRows } = convData;
    let targetBot: ActiveHandler = params.botRole ?? ActiveHandler.BOT_SALES;
    if (!params.botRole || targetBot === ActiveHandler.HUMAN) {
      const lastBotMsg = recentRows.find(
        (m) =>
          m.senderType === ActiveHandler.BOT_SALES ||
          m.senderType === ActiveHandler.BOT_MARKETING ||
          m.senderType === ActiveHandler.BOT_CS,
      );
      targetBot = (lastBotMsg?.senderType as ActiveHandler) ?? ActiveHandler.BOT_SALES;
    }

    const config = await this.getBotConfig(params.tenantId, targetBot);
    const apiKeyOverride = config?.encryptedApiKeys
      ? this.cryptoService.decrypt(config.encryptedApiKeys)
      : undefined;

    const chatHistory = [...recentRows]
      .reverse()
      .filter((r) => Boolean(r.content))
      .map((r) => ({
        role: (r.direction === MessageDirection.INBOUND ? 'user' : 'model') as 'user' | 'model',
        text: r.content!,
      }));

    const combinedPrompt = this.buildEffectiveSystemPrompt(
      config,
      'Anda adalah asisten WhatsApp bisnis yang ramah, singkat, dan menggunakan Bahasa Indonesia.',
      undefined,
      chatHistory.length > 0,
    );

    const relayInstruction =
      `Tim Pengelola / Admin internal baru saja memberikan jawaban/keputusan resmi berikut untuk disampaikan ke pelanggan (${contact.name || contact.phone}):\n` +
      `"${params.managerNote}"\n\n` +
      `Tugasmu sekarang: Sampaikan keputusan ini ke pelanggan dengan bahasa yang sopan, hangat, natural sesuai personamu, tanpa menyebut kata "sistem/AI/prompt", dan tanpa mengulang salam pembuka jika percakapan sedang berlangsung. Langsung tulis pesan balasan siap kirim untuk pelanggan.`;

    const llmRes = await this.llmAdapter.generate({
      tenantId: params.tenantId,
      modelName: config?.modelName ?? 'gemini-3.5-flash-lite',
      systemPrompt: combinedPrompt,
      userMessage: relayInstruction,
      contextChunks: [],
      chatHistory,
      apiKeyOverride,
    });

    const finalReply = (llmRes.text || params.managerNote).trim();
    const purpose =
      targetBot === ActiveHandler.BOT_SALES
        ? RoutingPurpose.SALES_CONVERSATION
        : RoutingPurpose.CS_SUPPORT;

    await this.sendAndSaveBotReply(
      params.tenantId,
      conv.id,
      conv.channelId,
      contact.phone,
      targetBot,
      purpose,
      finalReply,
      undefined,
      { bypassHumanGuard: true },
    );

    await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
      const nextNotes = [
        ...(conv.internalNotes ?? []),
        {
          id: randomUUID(),
          authorName: `${params.managerName} (via ${targetBot})`,
          text: `Keputusan pengelola diteruskan oleh bot: "${params.managerNote}"`,
          createdAt: new Date().toISOString(),
        },
      ];
      await tx
        .update(conversations)
        .set({
          activeHandler: targetBot,
          handoverReason: null,
          internalNotes: nextNotes,
          updatedAt: new Date(),
        })
        .where(eq(conversations.id, conv.id));
    });

    await Promise.all([
      this.redisService.client
        .set(`conv_handler:${params.tenantId}:${conv.id}`, targetBot, 'EX', 86400)
        .catch(() => null),
      this.redisService.client
        .del(`conv_handler:${params.tenantId}:${contact.phone}`)
        .catch(() => null),
    ]);

    return { ok: true, replyText: finalReply, botRole: targetBot };
  }

  private async updateConversationMemoryAsync(params: {
    tenantId: string;
    contactId: string;
    modelName: string;
    apiKeyOverride?: string;
    previousMemory: string;
    chatHistory: Array<{ role: 'user' | 'model'; text: string }>;
    latestUserText: string;
    latestBotReply: string;
  }): Promise<void> {
    try {
      const cdKey = `conv_mem_cd:${params.tenantId}:${params.contactId}`;
      const acquired = await this.redisService.client.set(cdKey, '1', 'EX', 60, 'NX');
      if (!acquired) return;

      const transcript = [
        ...params.chatHistory.slice(-6).map((m) => `${m.role === 'user' ? 'Customer' : 'Bot'}: ${m.text}`),
        `Customer: ${params.latestUserText}`,
        `Bot: ${params.latestBotReply}`,
      ].join('\n');

      const summaryRes = await this.llmAdapter.generate({
        tenantId: params.tenantId,
        modelName: params.modelName,
        systemPrompt:
          'Anda adalah pencatat memori konsistensi CRM. Rangkum maksimal 4 poin singkat (Bahasa Indonesia): (1) produk/topik yang diminati, (2) harga/promo/ongkir yang SUDAH diinfokan bot, (3) kesepakatan/janji terakhir, (4) catatan preferensi customer. Hanya tulis fakta yang benar-benar ada di chat.',
        userMessage: `${params.previousMemory ? `Memori Lama:\n${params.previousMemory}\n\n` : ''}Percakapan Terbaru:\n${transcript}`,
        apiKeyOverride: params.apiKeyOverride,
      });

      const memoryText = summaryRes.text.trim().slice(0, 1200);
      if (!memoryText) return;

      await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
        const [row] = await tx
          .select({ metadata: contacts.metadata })
          .from(contacts)
          .where(eq(contacts.id, params.contactId))
          .limit(1);
        const existingMeta = (row?.metadata ?? {}) as Record<string, unknown>;
        await tx
          .update(contacts)
          .set({
            metadata: {
              ...existingMeta,
              conversationMemory: memoryText,
              conversationMemoryUpdatedAt: new Date().toISOString(),
            },
            updatedAt: new Date(),
          })
          .where(eq(contacts.id, params.contactId));
      });
    } catch {
      // Non-fatal background memory update
    }
  }

  async invalidateTenantFaqCache(tenantId: string): Promise<void> {
    await this.redisService.client.incr(`faq_ver:${tenantId}`);
  }

  private async renderTenantTemplate(
    tenantId: string,
    template: string,
    customerName?: string | null,
  ): Promise<string> {
    const [tenant] = await this.databaseService.db
      .select({ name: tenants.name, quotas: tenants.quotas })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);
    const q = (tenant?.quotas as unknown as Record<string, unknown>) ?? {};
    const vars: Record<string, string> = {
      company_name: tenant?.name || 'Perusahaan Kami',
      company_phone: typeof q.companyPhone === 'string' && q.companyPhone ? q.companyPhone : '-',
      company_address: typeof q.companyAddress === 'string' && q.companyAddress ? q.companyAddress : '-',
      company_website: typeof q.companyWebsite === 'string' && q.companyWebsite ? q.companyWebsite : '-',
      customer_name: customerName?.trim() || 'Kak',
    };
    return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => vars[key] ?? '');
  }

  private async matchIntentRule(tenantId: string, text: string) {
    const rules = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      return tx
        .select()
        .from(botIntentRules)
        .where(and(eq(botIntentRules.isActive, true), isNull(botIntentRules.deletedAt)))
        .orderBy(desc(botIntentRules.priority));
    });

    const trimmed = text.trim();
    const lower = trimmed.toLowerCase();

    for (const rule of rules) {
      const mode = String(rule.matchType ?? 'contains').toLowerCase();
      const matched = rule.triggerKeywords.some((rawKw) => {
        const kw = String(rawKw ?? '').trim();
        if (!kw) return false;
        if (mode === 'exact') {
          return lower === kw.toLowerCase();
        }
        if (mode === 'regex') {
          if (kw.length > 120) return false;
          if (/(\([^)]*[+*][^)]*\))[+*]/.test(kw) || /\.\*\.\*/.test(kw)) {
            return false;
          }
          try {
            return new RegExp(kw, 'i').test(trimmed);
          } catch {
            return false;
          }
        }
        return lower.includes(kw.toLowerCase());
      });
      if (matched) {
        return rule;
      }
    }
    return undefined;
  }
  private async classifyIntent(
    tenantId: string,
    text: string,
    actionId?: string,
    currentHandler?: string,
  ): Promise<BotRole> {
    if (actionId) {
      if (actionId.includes('buy') || actionId.includes('checkout') || actionId.includes('sales')) {
        return BotRole.BOT_SALES;
      }
      if (actionId.includes('promo') || actionId.includes('mkt')) {
        return BotRole.BOT_MARKETING;
      }
    }

    const lower = text.toLowerCase();
    if (['harga', 'beli', 'order', 'pesan', 'diskon', 'katalog', 'stok'].some((k) => lower.includes(k))) {
      return BotRole.BOT_SALES;
    }
    if (['promo', 'voucher', 'kode', 'iklan', 'penawaran'].some((k) => lower.includes(k))) {
      return BotRole.BOT_MARKETING;
    }

    if (
      currentHandler === BotRole.BOT_SALES ||
      currentHandler === BotRole.BOT_MARKETING ||
      currentHandler === BotRole.BOT_CS
    ) {
      return currentHandler as BotRole;
    }

    const routerConfig = await this.getBotConfig(tenantId, BotRole.ROUTER);
    void routerConfig;
    return BotRole.BOT_CS;
  }

  private async getBotConfig(tenantId: string, botRole: string) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(botConfigs)
        .where(eq(botConfigs.botRole, botRole))
        .limit(1);
      return row;
    });
  }

  private normalizeWhatsAppText(text: string): string {
    return text.replace(/\*\*([^*\n]+)\*\*/g, '*$1*');
  }

  private async isConversationHumanPaused(
    tenantId: string,
    conversationId: string,
  ): Promise<boolean> {
    try {
      const cached = await this.redisService.client.get(
        `conv_handler:${tenantId}:${conversationId}`,
      );
      if (cached === ActiveHandler.HUMAN) return true;
    } catch {
      // Fallback to DB check below
    }

    const row = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [conv] = await tx
        .select({ activeHandler: conversations.activeHandler })
        .from(conversations)
        .where(eq(conversations.id, conversationId))
        .limit(1);
      return conv;
    });
    return row?.activeHandler === ActiveHandler.HUMAN;
  }

  private async markSystemOutboundMarker(
    tenantId: string,
    channelId: string,
    phone: string,
    providerMessageId?: string,
  ): Promise<void> {
    const cleanDigits = phone.replace(/[^0-9]/g, '');
    try {
      const ops: Array<Promise<unknown>> = [
        this.redisService.client.set(
          `sys_outbound_recent:${tenantId}:${channelId}:${cleanDigits}`,
          '1',
          'EX',
          10,
        ),
      ];
      if (providerMessageId && providerMessageId.trim()) {
        ops.push(
          this.redisService.client.set(
            `sys_outbound_id:${tenantId}:${providerMessageId.trim()}`,
            '1',
            'EX',
            120,
          ),
        );
      }
      await Promise.all(ops);
    } catch {
      // Non-fatal
    }
  }

  private async sendAndSaveBotReply(
    tenantId: string,
    conversationId: string,
    channelId: string,
    phone: string,
    senderType: string,
    purpose: RoutingPurpose,
    rawText: string,
    media?: {
      base64: string;
      mimeType: string;
      fileName: string;
      mediaType: 'image' | 'document';
    },
    options?: {
      skipTypingDelay?: boolean;
      typingDelayMs?: number;
      preserveHandler?: boolean;
      bypassHumanGuard?: boolean;
    },
  ): Promise<void> {
    // Pre-send Human Takeover Guard: never send or overwrite activeHandler if human took over mid-flight
    if (!options?.bypassHumanGuard) {
      if (await this.isConversationHumanPaused(tenantId, conversationId)) {
        this.logger.info(
          { tenantId, conversationId, senderType },
          'Aborting bot reply: conversation taken over by human mid-flight',
        );
        return;
      }
    }

    const text = this.normalizeWhatsAppText(rawText);
    const channelInfo = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [ch] = await tx
        .select({ engineType: waChannels.engineType, instanceName: waChannels.instanceName })
        .from(waChannels)
        .where(eq(waChannels.id, channelId))
        .limit(1);
      return ch;
    });

    if (channelInfo?.engineType === 'TELEGRAM') {
      const botToken = this.omnichannelService
        ? await this.omnichannelService.getTelegramBotTokenByChannelId(tenantId, channelId)
        : null;
      const chatId = phone.replace(/^tg_/, '');
      if (botToken && chatId) {
        try {
          await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, text }),
            signal: AbortSignal.timeout(8000),
          });
        } catch {
          // Non-fatal in offline/test mode
        }
      }
    } else if (channelInfo?.engineType !== 'WEB_CHAT') {
      if (!options?.skipTypingDelay && channelInfo?.instanceName) {
        const delayMs =
          options?.typingDelayMs !== undefined
            ? Math.min(Math.max(Math.round(options.typingDelayMs), 0), 2500)
            : Math.min(1200, Math.max(700, 600 + Math.round(text.length * 4)));
        if (delayMs > 0) {
          await this.evolutionApiClient.sendPresence(channelInfo.instanceName, phone, {
            presence: 'composing',
            delayMs,
          });
          await new Promise((r) => setTimeout(r, delayMs));
        }
      }

      // Re-check after typing delay right before sending
      if (!options?.bypassHumanGuard) {
        if (await this.isConversationHumanPaused(tenantId, conversationId)) {
          this.logger.info(
            { tenantId, conversationId, senderType },
            'Aborting bot reply after typing delay: conversation taken over by human',
          );
          return;
        }
      }

      try {
        await this.channelRouter.sendMessage({
          tenantId,
          purpose,
          recipientPhone: phone,
          preferredChannelId: channelId,
          text,
          media: media
            ? {
                base64: media.base64,
                mimeType: media.mimeType,
                fileName: media.fileName,
                caption: text,
              }
            : undefined,
        });
      } catch {
        // Do not crash worker if Evolution API is unreachable in test/offline mode
      }
    }

    const shouldPreserve = options?.preserveHandler === true || senderType === 'system';

    const saved = await this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [msg] = await tx
        .insert(messages)
        .values({
          tenantId,
          conversationId,
          channelId,
          direction: MessageDirection.OUTBOUND,
          senderType,
          content: text,
        })
        .returning();

      await tx
        .update(conversations)
        .set({
          ...(shouldPreserve ? {} : { activeHandler: senderType }),
          lastMessageAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          shouldPreserve
            ? eq(conversations.id, conversationId)
            : options?.bypassHumanGuard
              ? eq(conversations.id, conversationId)
              : and(
                  eq(conversations.id, conversationId),
                  sql`${conversations.activeHandler} <> ${ActiveHandler.HUMAN}`,
                ),
        );

      return msg;
    });

    this.inboxGateway.emitToTenant(tenantId, 'message:new', {
      conversationId,
      message: saved,
    });
  }
  private async detectAndRecordCtwaAttribution(params: {
    tenantId: string;
    contactId: string;
    contactName?: string | null;
    conversationId: string;
    channelId: string;
    text: string;
    referral?: CtwaReferralPayload;
  }): Promise<{
    flowId: string | null;
    defaultGreeting: string | null;
    handedOver?: boolean;
    campaignName?: string;
  } | null> {
    const runAttribution = async (supportsExtendedSchema: boolean) =>
      this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
        const campaigns = supportsExtendedSchema
          ? await tx
              .select()
              .from(ctwaCampaigns)
              .where(and(eq(ctwaCampaigns.isActive, true), sql`${ctwaCampaigns.deletedAt} IS NULL`))
          : await tx
              .select({
                id: ctwaCampaigns.id,
                name: ctwaCampaigns.name,
                platform: ctwaCampaigns.platform,
                adCode: ctwaCampaigns.adCode,
                triggerKeyword: ctwaCampaigns.triggerKeyword,
                autoTag: ctwaCampaigns.autoTag,
                flowId: ctwaCampaigns.flowId,
                defaultGreeting: ctwaCampaigns.defaultGreeting,
              })
              .from(ctwaCampaigns)
              .where(eq(ctwaCampaigns.isActive, true));

        if (!campaigns.length && !params.referral) return null;

        const lowerText = params.text.trim().toLowerCase();
        const sourceId = params.referral?.sourceId?.trim();
        const matched = campaigns.find((c) => {
          const metaAdId = (c as { metaAdId?: string | null }).metaAdId;
          if (sourceId && metaAdId && metaAdId === sourceId) return true;
          if (sourceId && c.adCode === sourceId) return true;
          if (params.referral?.sourceUrl && params.referral.sourceUrl.includes(c.adCode)) return true;
          if (c.triggerKeyword && lowerText.includes(c.triggerKeyword.trim().toLowerCase())) {
            return true;
          }
          return false;
        });

        const nowIso = new Date().toISOString();
        const attribution: CtwaAttributionRecord = {
          campaignId: matched?.id ?? null,
          campaignName: matched?.name ?? null,
          adCode: matched?.adCode ?? null,
          platform: matched?.platform ?? (params.referral ? 'meta_ads' : null),
          ctwaClid: params.referral?.ctwaClid ?? null,
          sourceId: params.referral?.sourceId ?? null,
          sourceUrl: params.referral?.sourceUrl ?? null,
          sourceType: params.referral?.sourceType ?? null,
          headline: params.referral?.headline ?? null,
          body: params.referral?.body ?? null,
          mediaType: params.referral?.mediaType ?? null,
          attributedAt: nowIso,
        };

        const attributionJson = attribution as unknown as Record<string, unknown>;

        if (!matched) {
          if (params.referral) {
            const adLabel =
              params.referral.headline ||
              params.referral.sourceUrl ||
              (params.referral.sourceId ? `Meta Ad ${params.referral.sourceId}` : 'Meta Ads');

            if (supportsExtendedSchema) {
              await tx
                .update(contacts)
                .set({
                  adSource: adLabel.slice(0, 150),
                  firstTouchAttribution: sql`COALESCE(${contacts.firstTouchAttribution}, ${JSON.stringify(attribution)}::jsonb)`,
                  lastTouchAttribution: attributionJson,
                  tags: sql`CASE WHEN NOT ('CTWA' = ANY(tags)) THEN array_append(tags, 'CTWA') ELSE tags END`,
                  updatedAt: new Date(),
                })
                .where(eq(contacts.id, params.contactId));

              await tx
                .update(conversations)
                .set({
                  ctwaAttribution: attributionJson,
                  updatedAt: new Date(),
                })
                .where(eq(conversations.id, params.conversationId));
            } else {
              await tx
                .update(contacts)
                .set({
                  adSource: adLabel.slice(0, 150),
                  tags: sql`CASE WHEN NOT ('CTWA' = ANY(tags)) THEN array_append(tags, 'CTWA') ELSE tags END`,
                  updatedAt: new Date(),
                })
                .where(eq(contacts.id, params.contactId));
            }

            // Enqueue LeadSubmitted for unmatched Meta CTWA ads carrying ctwa_clid
            if (supportsExtendedSchema && params.referral.ctwaClid && this.ctwaCapiService) {
              void this.ctwaCapiService.enqueueConversionEvent({
                tenantId: params.tenantId,
                contactId: params.contactId,
                ctwaClid: params.referral.ctwaClid,
                eventName: 'LeadSubmitted',
              });
            }
          }
          return null;
        }

        const clid = params.referral?.ctwaClid?.trim() || null;
        let existingEventId: string | null = null;

        if (supportsExtendedSchema && clid) {
          const [byClid] = await tx
            .select({ id: ctwaEvents.id })
            .from(ctwaEvents)
            .where(
              and(
                eq(ctwaEvents.ctwaClid, clid),
                eq(ctwaEvents.eventType, 'lead'),
              ),
            )
            .limit(1);
          existingEventId = byClid?.id ?? null;
        } else {
          const [byCampaign] = await tx
            .select({ id: ctwaEvents.id })
            .from(ctwaEvents)
            .where(
              and(
                eq(ctwaEvents.ctwaCampaignId, matched.id),
                eq(ctwaEvents.contactId, params.contactId),
                eq(ctwaEvents.eventType, 'lead'),
              ),
            )
            .limit(1);
          existingEventId = byCampaign?.id ?? null;
        }

        let createdEventId: string | null = null;
        if (!existingEventId) {
          const insertRes = await tx
            .insert(ctwaEvents)
            .values(
              supportsExtendedSchema
                ? {
                    tenantId: params.tenantId,
                    ctwaCampaignId: matched.id,
                    contactId: params.contactId,
                    conversationId: params.conversationId,
                    channelId: params.channelId,
                    eventType: 'lead',
                    ctwaClid: clid,
                    sourceId: params.referral?.sourceId ?? null,
                    mediaType: params.referral?.mediaType ?? null,
                    referralData: (params.referral ?? {
                      matchedText: params.text.slice(0, 120),
                    }) as Record<string, unknown>,
                  }
                : {
                    tenantId: params.tenantId,
                    ctwaCampaignId: matched.id,
                    contactId: params.contactId,
                    channelId: params.channelId,
                    eventType: 'lead',
                    referralData: (params.referral ?? {
                      matchedText: params.text.slice(0, 120),
                    }) as Record<string, unknown>,
                  },
            )
            .onConflictDoNothing()
            .returning({ id: ctwaEvents.id });

          createdEventId = insertRes[0]?.id ?? null;

          if (createdEventId) {
            await tx
              .update(ctwaCampaigns)
              .set({
                leadsCount: sql`${ctwaCampaigns.leadsCount} + 1`,
                updatedAt: new Date(),
              })
              .where(eq(ctwaCampaigns.id, matched.id));
          }
        }

        // Always update Last-Touch (and First-Touch only if NULL) + auto-tag
        if (supportsExtendedSchema) {
          await tx
            .update(contacts)
            .set({
              adSource: matched.name,
              firstTouchAttribution: sql`COALESCE(${contacts.firstTouchAttribution}, ${JSON.stringify(attribution)}::jsonb)`,
              lastTouchAttribution: attributionJson,
              tags: sql`CASE WHEN NOT (${matched.autoTag} = ANY(tags)) THEN array_append(tags, ${matched.autoTag}) ELSE tags END`,
              updatedAt: new Date(),
            })
            .where(eq(contacts.id, params.contactId));

          const fullMatched = matched as typeof ctwaCampaigns.$inferSelect;
          let targetAgentId: string | undefined;
          if (fullMatched.assignMode === 'specific_agent' && fullMatched.assignedAgentId) {
            targetAgentId = fullMatched.assignedAgentId;
          } else if (
            fullMatched.assignMode === 'round_robin' &&
            Array.isArray(fullMatched.assignedAgentIds) &&
            fullMatched.assignedAgentIds.length > 0
          ) {
            const counter = await this.redisService.client
              .incr(`ctwa:rr:${params.tenantId}:${matched.id}`)
              .catch(() => 1);
            targetAgentId =
              fullMatched.assignedAgentIds[Math.abs(counter - 1) % fullMatched.assignedAgentIds.length];
          }

          await tx
            .update(conversations)
            .set({
              ctwaCampaignId: matched.id,
              ctwaAttribution: attributionJson,
              ...(targetAgentId ? { assignedAgentId: targetAgentId } : {}),
              ...(fullMatched.handoverToHuman
                ? {
                    activeHandler: ActiveHandler.HUMAN,
                    handoverReason: `Lead dari Iklan CTWA: ${matched.name}`,
                  }
                : {}),
              updatedAt: new Date(),
            })
            .where(eq(conversations.id, params.conversationId));

          if (createdEventId && clid && fullMatched.capiAutoLead !== false && this.ctwaCapiService) {
            void this.ctwaCapiService.enqueueConversionEvent({
              tenantId: params.tenantId,
              ctwaCampaignId: matched.id,
              ctwaEventId: createdEventId,
              contactId: params.contactId,
              ctwaClid: clid,
              eventName: fullMatched.capiLeadEventName || 'LeadSubmitted',
            });
          }
        } else {
          await tx
            .update(contacts)
            .set({
              adSource: matched.name,
              tags: sql`CASE WHEN NOT (${matched.autoTag} = ANY(tags)) THEN array_append(tags, ${matched.autoTag}) ELSE tags END`,
              updatedAt: new Date(),
            })
            .where(eq(contacts.id, params.contactId));
        }

        const renderedGreeting =
          createdEventId && matched.defaultGreeting
            ? renderCtwaGreeting(matched.defaultGreeting, {
                name: params.contactName,
                headline: params.referral?.headline,
                campaignName: matched.name,
              })
            : null;

        return {
          flowId: matched.flowId ?? null,
          defaultGreeting: renderedGreeting,
          handedOver: supportsExtendedSchema
            ? Boolean((matched as typeof ctwaCampaigns.$inferSelect).handoverToHuman)
            : false,
          campaignName: matched.name,
        };
      });

    try {
      return await runAttribution(true);
    } catch (err) {
      if (isCtwaMissingSchemaError(err)) {
        return runAttribution(false);
      }
      this.logger.warn(
        { tenantId: params.tenantId, contactId: params.contactId, err: err instanceof Error ? err.message : 'ctwa_err' },
        'CTWA attribution recording failed (non-fatal)',
      );
      return null;
    }
  }
}
