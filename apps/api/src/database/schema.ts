import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  integer,
  bigint,
  jsonb,
  timestamp,
  customType,
} from 'drizzle-orm/pg-core';
import type { BroadcastThrottleConfig, ChannelDelayConfig, TenantQuotas } from '@crm/shared';

const vector768 = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return 'vector(768)';
  },
  toDriver(value: number[]): string {
    return `[${value.join(',')}]`;
  },
  fromDriver(value: string): number[] {
    return value
      .replace(/^\[|\]$/g, '')
      .split(',')
      .filter(Boolean)
      .map(Number);
  },
});

export const tenants = pgTable('tenants', {
  id: uuid('id').defaultRandom().primaryKey(),
  shortId: varchar('short_id', { length: 16 }).notNull().unique(),
  name: varchar('name', { length: 150 }).notNull(),
  slug: varchar('slug', { length: 100 }).notNull().unique(),
  apiKeyPrefix: varchar('api_key_prefix', { length: 24 }).notNull(),
  apiKeyHash: text('api_key_hash').notNull(),
  quotas: jsonb('quotas').$type<TenantQuotas>().notNull(),
  timezone: varchar('timezone', { length: 64 }).notNull().default('Asia/Jakarta'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  email: varchar('email', { length: 255 }).notNull(),
  passwordHash: text('password_hash').notNull(),
  fullName: varchar('full_name', { length: 150 }).notNull(),
  role: varchar('role', { length: 32 }).notNull().default('agent'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const waChannels = pgTable('wa_channels', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 120 }).notNull(),
  phoneNumber: varchar('phone_number', { length: 32 }),
  instanceName: varchar('instance_name', { length: 120 }).notNull().unique(),
  engineType: varchar('engine_type', { length: 32 }).notNull(),
  numberKey: varchar('number_key', { length: 64 }).notNull().unique(),
  webhookForwardUrl: text('webhook_forward_url'),
  delayConfig: jsonb('delay_config').$type<ChannelDelayConfig>(),
  poolGroup: varchar('pool_group', { length: 64 }),
  warmupDailyLimit: integer('warmup_daily_limit').notNull().default(100),
  status: varchar('status', { length: 32 }).notNull().default('close'),
  encryptedCredentials: text('encrypted_credentials'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const contacts = pgTable('contacts', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  phone: varchar('phone', { length: 32 }).notNull(),
  name: varchar('name', { length: 150 }),
  email: varchar('email', { length: 255 }),
  tags: text('tags').array().notNull().default([]),
  leadScore: integer('lead_score').notNull().default(0),
  optInBroadcast: boolean('opt_in_broadcast').notNull().default(true),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const salesDeals = pgTable('sales_deals', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  contactId: uuid('contact_id')
    .notNull()
    .references(() => contacts.id, { onDelete: 'cascade' }),
  title: varchar('title', { length: 200 }).notNull(),
  stage: varchar('stage', { length: 64 }).notNull().default('new'),
  valueAmount: bigint('value_amount', { mode: 'number' }).notNull().default(0),
  currency: varchar('currency', { length: 8 }).notNull().default('IDR'),
  assignedUserId: uuid('assigned_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const conversations = pgTable('conversations', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  contactId: uuid('contact_id')
    .notNull()
    .references(() => contacts.id, { onDelete: 'cascade' }),
  channelId: uuid('channel_id')
    .notNull()
    .references(() => waChannels.id, { onDelete: 'cascade' }),
  activeHandler: varchar('active_handler', { length: 32 }).notNull().default('bot_cs'),
  handoverReason: text('handover_reason'),
  unreadCount: integer('unread_count').notNull().default(0),
  status: varchar('status', { length: 32 }).notNull().default('open'),
  lastMessageAt: timestamp('last_message_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const messages = pgTable('messages', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  conversationId: uuid('conversation_id')
    .notNull()
    .references(() => conversations.id, { onDelete: 'cascade' }),
  channelId: uuid('channel_id')
    .notNull()
    .references(() => waChannels.id, { onDelete: 'cascade' }),
  direction: varchar('direction', { length: 16 }).notNull(),
  senderType: varchar('sender_type', { length: 32 }).notNull(),
  content: text('content'),
  mediaUrl: text('media_url'),
  ctaPayload: jsonb('cta_payload').$type<Record<string, unknown>>(),
  externalMessageId: varchar('external_message_id', { length: 128 }),
  status: varchar('status', { length: 32 }).notNull().default('sent'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const broadcastCampaigns = pgTable('broadcast_campaigns', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  channelId: uuid('channel_id').references(() => waChannels.id, { onDelete: 'set null' }),
  name: varchar('name', { length: 180 }).notNull(),
  status: varchar('status', { length: 32 }).notNull().default('draft'),
  templateContent: text('template_content').notNull(),
  ctaPayload: jsonb('cta_payload').$type<Record<string, unknown>>(),
  throttleConfig: jsonb('throttle_config').$type<BroadcastThrottleConfig>(),
  totalTargets: integer('total_targets').notNull().default(0),
  sentCount: integer('sent_count').notNull().default(0),
  failedCount: integer('failed_count').notNull().default(0),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const broadcastLogs = pgTable('broadcast_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  campaignId: uuid('campaign_id')
    .notNull()
    .references(() => broadcastCampaigns.id, { onDelete: 'cascade' }),
  contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
  channelId: uuid('channel_id').references(() => waChannels.id, { onDelete: 'set null' }),
  phone: varchar('phone', { length: 32 }).notNull(),
  status: varchar('status', { length: 32 }).notNull().default('pending'),
  errorReason: text('error_reason'),
  ctaActionId: varchar('cta_action_id', { length: 128 }),
  ctaClickedAt: timestamp('cta_clicked_at', { withTimezone: true }),
  repliedAt: timestamp('replied_at', { withTimezone: true }),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const botConfigs = pgTable('bot_configs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  botRole: varchar('bot_role', { length: 32 }).notNull(),
  isActive: boolean('is_active').notNull().default(true),
  systemPrompt: text('system_prompt').notNull(),
  modelName: varchar('model_name', { length: 64 }).notNull().default('gemini-2.5-flash'),
  toolsConfig: jsonb('tools_config').$type<Record<string, unknown>>().notNull().default({}),
  encryptedApiKeys: text('encrypted_api_keys'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const knowledgeChunks = pgTable('knowledge_chunks', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  botRole: varchar('bot_role', { length: 32 }).notNull(),
  sourceName: varchar('source_name', { length: 255 }).notNull(),
  content: text('content').notNull(),
  embedding: vector768('embedding'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const externalApiLogs = pgTable('external_api_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  channelId: uuid('channel_id').references(() => waChannels.id, { onDelete: 'set null' }),
  idempotencyKey: varchar('idempotency_key', { length: 128 }),
  endpoint: varchar('endpoint', { length: 120 }).notNull(),
  requestPayload: jsonb('request_payload').$type<Record<string, unknown>>().notNull(),
  status: varchar('status', { length: 32 }).notNull().default('queued'),
  errorMessage: text('error_message'),
  responsePayload: jsonb('response_payload').$type<Record<string, unknown>>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
