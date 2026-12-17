import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';
import {
  ActiveHandler,
  BotRole,
  MessageDirection,
  RoutingPurpose,
} from '@crm/shared';
import { CryptoService } from '../../common/crypto.service';
import { DatabaseService } from '../../database/database.service';
import {
  botConfigs,
  contacts,
  conversations,
  messages,
  salesDeals,
} from '../../database/schema';
import { InboxGateway } from '../inbox/inbox.gateway';
import { RagSearchService } from '../knowledge/rag-search.service';
import { ChannelRouterService } from '../messaging/channel-router.service';
import { RedisService } from '../redis/redis.service';
import { HandoverService } from './handover.service';
import { LlmProviderAdapter } from './llm-provider.adapter';

const OPT_OUT_KEYWORDS = ['STOP', 'UNSUB', 'UNSUBSCRIBE', 'BERHENTI'];
const HUMAN_HANDOVER_KEYWORDS = ['admin', 'cs', 'manusia', 'operator', 'customer service'];
const ANGRY_KEYWORDS = ['marah', 'kecewa', 'penipu', 'parah', 'lambat sekali', 'komplain keras'];

@Injectable()
export class BotOrchestratorService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly ragSearchService: RagSearchService,
    private readonly llmAdapter: LlmProviderAdapter,
    private readonly handoverService: HandoverService,
    private readonly channelRouter: ChannelRouterService,
    private readonly inboxGateway: InboxGateway,
    private readonly cryptoService: CryptoService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(BotOrchestratorService.name);
  }

  async handleInboundMessage(params: {
    tenantId: string;
    channelId: string;
    phone: string;
    text: string;
    actionId?: string;
    externalMessageId?: string;
  }): Promise<{ handledBy: string; skippedLlm: boolean; replyText?: string }> {
    const cleanPhone = params.phone.replace(/[^0-9]/g, '');

    // Upsert contact & conversation, and persist inbound message inside RLS transaction
    const { contact, conversation, inboundMsg } = await this.databaseService.runInTenantTransaction(
      params.tenantId,
      async (tx) => {
        const [c] = await tx
          .insert(contacts)
          .values({
            tenantId: params.tenantId,
            phone: cleanPhone,
          })
          .onConflictDoUpdate({
            target: [contacts.tenantId, contacts.phone],
            set: { updatedAt: new Date() },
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
          .returning();

        await tx
          .update(conversations)
          .set({
            lastMessageAt: new Date(),
            unreadCount: sql`${conversations.unreadCount} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(conversations.id, conv.id));

        return { contact: c, conversation: conv, inboundMsg: msg };
      },
    );

    this.inboxGateway.emitToTenant(params.tenantId, 'message:new', {
      conversationId: conversation.id,
      message: inboundMsg,
    });

    // STEP 1: Check Human Handover (Redis + DB conversations.active_handler)
    const cachedHandler = await this.redisService.client.get(
      `conv_handler:${params.tenantId}:${cleanPhone}`,
    );
    const activeHandler = cachedHandler || conversation.activeHandler;

    if (activeHandler === ActiveHandler.HUMAN) {
      this.logger.info(
        { tenantId: params.tenantId, conversationId: conversation.id },
        'Conversation is in human handover mode; skipping LLM call',
      );
      return { handledBy: ActiveHandler.HUMAN, skippedLlm: true };
    }

    // STEP 2: Check Opt-Out & CTA Action
    const upperText = params.text.trim().toUpperCase();
    if (OPT_OUT_KEYWORDS.includes(upperText)) {
      await this.databaseService.runInTenantTransaction(params.tenantId, async (tx) => {
        await tx
          .update(contacts)
          .set({ optInBroadcast: false, updatedAt: new Date() })
          .where(eq(contacts.id, contact.id));
      });

      const confirmText =
        'Baik, nomor Anda telah kami keluarkan dari daftar pesan promo. Anda tetap dapat menghubungi kami kapan saja.';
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

    // STEP 3: Intent Router -> bot_marketing / bot_sales / bot_cs
    const targetBot = await this.classifyIntent(
      params.tenantId,
      params.text,
      params.actionId,
      activeHandler,
    );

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

    return this.executeBot({
      tenantId: params.tenantId,
      botRole: targetBot,
      conversationId: conversation.id,
      contactId: contact.id,
      channelId: params.channelId,
      phone: cleanPhone,
      userText: params.text,
      actionId: params.actionId,
    });
  }

  async simulateBotChat(params: {
    tenantId: string;
    botRole: BotRole;
    message: string;
  }) {
    const config = await this.getBotConfig(params.tenantId, params.botRole);
    const ragChunks =
      params.botRole === BotRole.BOT_SALES || params.botRole === BotRole.BOT_CS
        ? await this.ragSearchService.search({
            tenantId: params.tenantId,
            botRole: params.botRole,
            query: params.message,
          })
        : [];

    const apiKeyOverride = config?.encryptedApiKeys
      ? this.cryptoService.decrypt(config.encryptedApiKeys)
      : undefined;

    const llmRes = await this.llmAdapter.generate({
      tenantId: params.tenantId,
      modelName: config?.modelName ?? 'gemini-2.5-flash',
      systemPrompt:
        config?.systemPrompt ?? `Anda adalah ${params.botRole} yang ramah dan membantu.`,
      userMessage: params.message,
      contextChunks: ragChunks.map((c) => c.content),
      apiKeyOverride,
    });

    return {
      botRole: params.botRole,
      reply: llmRes.text,
      ragMatches: ragChunks,
      tokensUsed: llmRes.totalTokens,
    };
  }

  private async executeBot(params: {
    tenantId: string;
    botRole: BotRole;
    conversationId: string;
    contactId: string;
    channelId: string;
    phone: string;
    userText: string;
    actionId?: string;
  }): Promise<{ handledBy: string; skippedLlm: boolean; replyText?: string }> {
    const config = await this.getBotConfig(params.tenantId, params.botRole);
    if (config && !config.isActive) {
      return { handledBy: params.botRole, skippedLlm: true };
    }

    const ragChunks =
      params.botRole === BotRole.BOT_SALES || params.botRole === BotRole.BOT_CS
        ? await this.ragSearchService.search({
            tenantId: params.tenantId,
            botRole: params.botRole,
            query: params.userText,
          })
        : [];

    const tools =
      params.botRole === BotRole.BOT_SALES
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
              name: 'request_human_handover',
              description: 'Serahkan percakapan ke admin manusia',
              parameters: {
                type: 'object',
                properties: { reason: { type: 'string' } },
                required: ['reason'],
              },
            },
          ]
        : undefined;

    const apiKeyOverride = config?.encryptedApiKeys
      ? this.cryptoService.decrypt(config.encryptedApiKeys)
      : undefined;

    const llmRes = await this.llmAdapter.generate({
      tenantId: params.tenantId,
      modelName: config?.modelName ?? 'gemini-2.5-flash',
      systemPrompt:
        config?.systemPrompt ??
        'Anda adalah asisten WhatsApp bisnis yang ramah, singkat, dan menggunakan Bahasa Indonesia.',
      userMessage: params.userText,
      contextChunks: ragChunks.map((c) => c.content),
      tools,
      apiKeyOverride,
    });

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
      } else if (call.name === 'request_human_handover') {
        await this.handoverService.requestHandover({
          tenantId: params.tenantId,
          conversationId: params.conversationId,
          phone: params.phone,
          channelId: params.channelId,
          reason: String(call.args.reason ?? 'Diminta oleh AI Bot'),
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

    const purpose =
      params.botRole === BotRole.BOT_SALES
        ? RoutingPurpose.SALES_CONVERSATION
        : RoutingPurpose.CS_SUPPORT;

    if (llmRes.text) {
      await this.sendAndSaveBotReply(
        params.tenantId,
        params.conversationId,
        params.channelId,
        params.phone,
        params.botRole,
        purpose,
        llmRes.text,
      );
    }

    return { handledBy: params.botRole, skippedLlm: false, replyText: llmRes.text };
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

  private async getBotConfig(tenantId: string, botRole: BotRole) {
    return this.databaseService.runInTenantTransaction(tenantId, async (tx) => {
      const [row] = await tx
        .select()
        .from(botConfigs)
        .where(eq(botConfigs.botRole, botRole))
        .limit(1);
      return row;
    });
  }

  private async sendAndSaveBotReply(
    tenantId: string,
    conversationId: string,
    channelId: string,
    phone: string,
    senderType: string,
    purpose: RoutingPurpose,
    text: string,
  ): Promise<void> {
    try {
      await this.channelRouter.sendMessage({
        tenantId,
        purpose,
        recipientPhone: phone,
        preferredChannelId: channelId,
        text,
      });
    } catch {
      // Do not crash worker if Evolution API is unreachable in test/offline mode
    }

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
        .set({ activeHandler: senderType, lastMessageAt: new Date(), updatedAt: new Date() })
        .where(eq(conversations.id, conversationId));

      return msg;
    });

    this.inboxGateway.emitToTenant(tenantId, 'message:new', {
      conversationId,
      message: saved,
    });
  }
}
