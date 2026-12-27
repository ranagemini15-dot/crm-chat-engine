import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  integer,
  smallint,
  bigint,
  jsonb,
  timestamp,
  date,
  customType,
} from 'drizzle-orm/pg-core';
import type {
  BroadcastThrottleConfig,
  ChannelAutoReplyConfig,
  ChannelBusinessHours,
  ChannelDelayConfig,
  ChannelRoutingConfig,
  TenantQuotas,
  TenantSlaConfig,
} from '@crm/shared';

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

export interface TenantAiApiKeyItem {
  id: string;
  label: string;
  encryptedKey: string;
  isActive: boolean;
  createdAt: string;
}

export const tenants = pgTable('tenants', {
  id: uuid('id').defaultRandom().primaryKey(),
  shortId: varchar('short_id', { length: 16 }).notNull().unique(),
  name: varchar('name', { length: 150 }).notNull(),
  slug: varchar('slug', { length: 100 }).notNull().unique(),
  apiKeyPrefix: varchar('api_key_prefix', { length: 24 }).notNull(),
  apiKeyHash: text('api_key_hash').notNull(),
  quotas: jsonb('quotas').$type<TenantQuotas>().notNull(),
  timezone: varchar('timezone', { length: 64 }).notNull().default('Asia/Jakarta'),
  businessHours: jsonb('business_hours')
    .$type<{ startHour: number; endHour: number; followUpDelayHours: number }>()
    .notNull()
    .default({ startHour: 8, endHour: 20, followUpDelayHours: 4 }),
  slaConfig: jsonb('sla_config').$type<TenantSlaConfig | null>(),
  encryptedAiApiKey: text('encrypted_ai_api_key'),
  aiApiKeys: jsonb('ai_api_keys').$type<TenantAiApiKeyItem[]>().notNull().default([]),
  quickReplies: jsonb('quick_replies')
    .$type<Array<{ id: string; shortcut: string; title: string; text: string }>>()
    .notNull()
    .default([]),
  logoUrl: text('logo_url'),
  faviconUrl: text('favicon_url'),
  useLogoAsFavicon: boolean('use_logo_as_favicon').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const platformSettings = pgTable('platform_settings', {
  id: smallint('id').primaryKey().default(1),
  appName: varchar('app_name', { length: 150 }).notNull().default('CRMChatEngineBroadcast'),
  appLogoUrl: text('app_logo_url'),
  appFaviconUrl: text('app_favicon_url'),
  useAppLogoAsFavicon: boolean('use_app_logo_as_favicon').notNull().default(false),
  mediaStorageConfig: jsonb('media_storage_config')
    .$type<Record<string, unknown>>()
    .notNull()
    .default({ provider: 'local', fallbackToLocal: true }),
  mediaStorageEncryptedCredentials: text('media_storage_encrypted_credentials'),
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
  whatsappPhone: varchar('whatsapp_phone', { length: 32 }),
  briefingRole: varchar('briefing_role', { length: 16 }).notNull().default('none'),
  erpSalesPersonCode: varchar('erp_sales_person_code', { length: 64 }),
  spvUserId: uuid('spv_user_id'),
  briefingOptIn: boolean('briefing_opt_in').notNull().default(false),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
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
  webhookSecretEncrypted: text('webhook_secret_encrypted'),
  delayConfig: jsonb('delay_config').$type<ChannelDelayConfig>(),
  routingConfig: jsonb('routing_config').$type<ChannelRoutingConfig>(),
  autoReplyConfig: jsonb('auto_reply_config').$type<ChannelAutoReplyConfig>(),
  businessHours: jsonb('business_hours').$type<ChannelBusinessHours>(),
  poolGroup: varchar('pool_group', { length: 64 }),
  warmupDailyLimit: integer('warmup_daily_limit').notNull().default(100),
  status: varchar('status', { length: 32 }).notNull().default('close'),
  lastErrorCode: varchar('last_error_code', { length: 64 }),
  lastErrorMessage: text('last_error_message'),
  lastHealthCheckAt: timestamp('last_health_check_at', { withTimezone: true }),
  rateLimitedUntil: timestamp('rate_limited_until', { withTimezone: true }),
  connectedAt: timestamp('connected_at', { withTimezone: true }),
  encryptedCredentials: text('encrypted_credentials'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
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
  optOutAt: timestamp('opt_out_at', { withTimezone: true }),
  optOutReason: varchar('opt_out_reason', { length: 160 }),
  optOutSource: varchar('opt_out_source', { length: 32 }),
  lastActivityAt: timestamp('last_activity_at', { withTimezone: true }),
  adSource: varchar('ad_source', { length: 150 }),
  firstTouchAttribution: jsonb('first_touch_attribution').$type<Record<string, unknown> | null>(),
  lastTouchAttribution: jsonb('last_touch_attribution').$type<Record<string, unknown> | null>(),
  loyaltyPoints: integer('loyalty_points').notNull().default(0),
  loyaltyLifetimePoints: integer('loyalty_lifetime_points').notNull().default(0),
  loyaltyTotalSpend: bigint('loyalty_total_spend', { mode: 'number' }).notNull().default(0),
  loyaltyTier: varchar('loyalty_tier', { length: 32 }).notNull().default('Silver'),
  loyaltyTierUpdatedAt: timestamp('loyalty_tier_updated_at', { withTimezone: true }),
  birthDate: date('birth_date'),
  externalMemberId: varchar('external_member_id', { length: 120 }),
  erpPartnerId: integer('erp_partner_id'),
  erpPartnerCode: varchar('erp_partner_code', { length: 64 }),
  erpSalesPersonCode: varchar('erp_sales_person_code', { length: 64 }),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  isActive: boolean('is_active').notNull().default(true),
  inactiveReason: varchar('inactive_reason', { length: 160 }),
  consecutiveFailCount: integer('consecutive_fail_count').notNull().default(0),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const contactGroups = pgTable('contact_groups', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 120 }).notNull(),
  parentId: uuid('parent_id'),
  description: text('description'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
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
  assignedAgentId: uuid('assigned_agent_id').references(() => users.id, { onDelete: 'set null' }),
  ticketStatus: varchar('ticket_status', { length: 24 }).notNull().default('open'),
  ticketSubject: varchar('ticket_subject', { length: 200 }),
  ticketPriority: varchar('ticket_priority', { length: 24 }).notNull().default('normal'),
  internalNotes: jsonb('internal_notes')
    .$type<Array<{ id: string; authorName: string; text: string; createdAt: string }>>()
    .notNull()
    .default([]),
  unreadCount: integer('unread_count').notNull().default(0),
  followUpDueAt: timestamp('follow_up_due_at', { withTimezone: true }),
  followUpStatus: varchar('follow_up_status', { length: 32 }).notNull().default('none'),
  buyingIntentTopic: text('buying_intent_topic'),
  ctwaCampaignId: uuid('ctwa_campaign_id'),
  ctwaAttribution: jsonb('ctwa_attribution').$type<Record<string, unknown> | null>(),
  firstInboundAt: timestamp('first_inbound_at', { withTimezone: true }),
  firstBotReplyAt: timestamp('first_bot_reply_at', { withTimezone: true }),
  handoverAt: timestamp('handover_at', { withTimezone: true }),
  firstHumanReplyAt: timestamp('first_human_reply_at', { withTimezone: true }),
  firstHumanAgentId: uuid('first_human_agent_id').references(() => users.id, { onDelete: 'set null' }),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  frtBusinessSeconds: integer('frt_business_seconds'),
  botFrtSeconds: integer('bot_frt_seconds'),
  artBusinessSeconds: integer('art_business_seconds'),
  resolutionBusinessSeconds: integer('resolution_business_seconds'),
  slaBreached: boolean('sla_breached'),
  slaComputedAt: timestamp('sla_computed_at', { withTimezone: true }),
  csatScore: smallint('csat_score'),
  csatComment: text('csat_comment'),
  csatRatedAt: timestamp('csat_rated_at', { withTimezone: true }),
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
  senderUserId: uuid('sender_user_id').references(() => users.id, { onDelete: 'set null' }),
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
  campaignTag: varchar('campaign_tag', { length: 80 }),
  ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
  recipientTimezone: varchar('recipient_timezone', { length: 64 }).notNull().default('Asia/Jakarta'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const broadcastCalendarItems = pgTable('broadcast_calendar_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  type: varchar('type', { length: 20 }).notNull(),
  title: varchar('title', { length: 180 }).notNull(),
  description: text('description'),
  campaignTag: varchar('campaign_tag', { length: 80 }),
  ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
  startDate: date('start_date').notNull(),
  endDate: date('end_date').notNull(),
  status: varchar('status', { length: 24 }).notNull().default('pending'),
  colorToken: varchar('color_token', { length: 24 }).notNull().default('primary'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const broadcastRescheduleLogs = pgTable('broadcast_reschedule_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  campaignId: uuid('campaign_id')
    .notNull()
    .references(() => broadcastCampaigns.id, { onDelete: 'cascade' }),
  changedByUserId: uuid('changed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  previousScheduledAt: timestamp('previous_scheduled_at', { withTimezone: true }),
  newScheduledAt: timestamp('new_scheduled_at', { withTimezone: true }).notNull(),
  reason: text('reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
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
  displayName: varchar('display_name', { length: 120 }),
  description: text('description'),
  channelId: uuid('channel_id').references(() => waChannels.id, { onDelete: 'set null' }),
  channelIds: uuid('channel_ids').array().notNull().default([]),
  isActive: boolean('is_active').notNull().default(true),
  systemPrompt: text('system_prompt').notNull(),
  modelName: varchar('model_name', { length: 64 }).notNull().default('gemini-2.5-flash'),
  toolsConfig: jsonb('tools_config').$type<Record<string, unknown>>().notNull().default({}),
  encryptedApiKeys: text('encrypted_api_keys'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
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
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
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

export const botDbSources = pgTable('bot_db_sources', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 150 }).notNull(),
  dbType: varchar('db_type', { length: 32 }).notNull().default('postgresql'),
  encryptedConnectionUrl: text('encrypted_connection_url').notNull(),
  tableName: varchar('table_name', { length: 128 }),
  nameColumn: varchar('name_column', { length: 128 }),
  priceColumn: varchar('price_column', { length: 128 }),
  stockColumn: varchar('stock_column', { length: 128 }),
  descriptionColumn: varchar('description_column', { length: 128 }),
  customSql: text('custom_sql'),
  columnMappings: jsonb('column_mappings').$type<
    Array<{ column: string; label: string; isSearchable?: boolean; format?: 'text' | 'currency' }>
  >(),
  botRole: varchar('bot_role', { length: 32 }).notNull().default('bot_sales'),
  isActive: boolean('is_active').notNull().default(true),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});



export const botMediaLibrary = pgTable('bot_media_library', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  botRole: varchar('bot_role', { length: 32 }).notNull().default('bot_sales'),
  title: varchar('title', { length: 200 }).notNull(),
  description: text('description'),
  keywords: text('keywords'),
  mediaType: varchar('media_type', { length: 24 }).notNull().default('document'),
  mimeType: varchar('mime_type', { length: 120 }).notNull().default('application/pdf'),
  fileName: varchar('file_name', { length: 255 }).notNull(),
  filePath: text('file_path').notNull(),
  fallbackUrl: text('fallback_url'),
  aiSummary: text('ai_summary'),
  isActive: boolean('is_active').notNull().default(true),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const botIntentRules = pgTable('bot_intent_rules', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  intentName: varchar('intent_name', { length: 150 }).notNull(),
  triggerKeywords: text('trigger_keywords').array().notNull().default([]),
  matchType: varchar('match_type', { length: 16 }).notNull().default('contains'),
  targetBotRole: varchar('target_bot_role', { length: 32 }).notNull(),
  attitudePrompt: text('attitude_prompt').notNull(),
  autoReplyTemplate: text('auto_reply_template'),
  priority: integer('priority').notNull().default(10),
  sourceConversationId: uuid('source_conversation_id').references(() => conversations.id, {
    onDelete: 'set null',
  }),
  isActive: boolean('is_active').notNull().default(true),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});


export interface WaFlowStep {
  key: string;
  label: string;
  prompt: string;
  fieldType:
    | 'text'
    | 'number'
    | 'phone'
    | 'select'
    | 'email'
    | 'date'
    | 'buttons'
    | 'list'
    | 'update_contact'
    | 'call_webhook'
    | 'assign_agent';
  options?: string[];
  required: boolean;
  validationHint?: string;
  maxRetries?: number;
  headerText?: string;
  buttonText?: string;
  contactField?: 'name' | 'email' | 'companyName' | 'tag';
  webhookUrl?: string;
  webhookMethod?: 'GET' | 'POST';
  assignAgentId?: string;
  assignTeam?: string;
}

export const waFlows = pgTable('wa_flows', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 150 }).notNull(),
  description: text('description'),
  triggerKeywords: text('trigger_keywords').array().notNull().default([]),
  botId: uuid('bot_id').references(() => botConfigs.id, { onDelete: 'set null' }),
  mode: varchar('mode', { length: 32 }).notNull().default('conversational'),
  metaFlowId: varchar('meta_flow_id', { length: 120 }),
  flowJson: jsonb('flow_json').$type<Record<string, unknown> | null>(),
  metaStatus: varchar('meta_status', { length: 24 }).notNull().default('DRAFT'),
  metaCategories: text('meta_categories').array().notNull().default(['OTHER']),
  dataApiVersion: varchar('data_api_version', { length: 16 }).notNull().default('3.0'),
  metaValidationErrors: jsonb('meta_validation_errors')
    .$type<Array<Record<string, unknown>>>()
    .notNull()
    .default([]),
  metaPreviewUrl: text('meta_preview_url'),
  metaSyncedAt: timestamp('meta_synced_at', { withTimezone: true }),
  steps: jsonb('steps').$type<WaFlowStep[]>().notNull().default([]),
  completionMessage: text('completion_message')
    .notNull()
    .default('Terima kasih! Data Anda sudah kami terima dan sedang diproses tim kami.'),
  createDeal: boolean('create_deal').notNull().default(true),
  dealTitleTemplate: varchar('deal_title_template', { length: 200 }).default('Order dari {{name}}'),
  autoTag: varchar('auto_tag', { length: 80 }),
  encryptedSecrets: text('encrypted_secrets'),
  submissionsCount: integer('submissions_count').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const waFlowSubmissions = pgTable('wa_flow_submissions', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  flowId: uuid('flow_id')
    .notNull()
    .references(() => waFlows.id, { onDelete: 'cascade' }),
  contactId: uuid('contact_id')
    .notNull()
    .references(() => contacts.id, { onDelete: 'cascade' }),
  conversationId: uuid('conversation_id').references(() => conversations.id, { onDelete: 'set null' }),
  answers: jsonb('answers').$type<Record<string, unknown>>().notNull().default({}),
  dealId: uuid('deal_id').references(() => salesDeals.id, { onDelete: 'set null' }),
  status: varchar('status', { length: 32 }).notNull().default('completed'),
  waMessageId: varchar('wa_message_id', { length: 160 }),
  flowToken: varchar('flow_token', { length: 200 }),
  source: varchar('source', { length: 24 }).notNull().default('conversational'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const waFlowMetaConfigs = pgTable('wa_flow_meta_configs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .unique()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  wabaId: varchar('waba_id', { length: 100 }),
  phoneNumberId: varchar('phone_number_id', { length: 100 }),
  graphApiVersion: varchar('graph_api_version', { length: 16 }).notNull().default('v21.0'),
  endpointToken: varchar('endpoint_token', { length: 96 }).notNull().unique(),
  encryptedAccessToken: text('encrypted_access_token'),
  encryptedAppSecret: text('encrypted_app_secret'),
  encryptedPrivateKey: text('encrypted_private_key'),
  encryptedPrivateKeyPassphrase: text('encrypted_private_key_passphrase'),
  publicKeyPem: text('public_key_pem'),
  publicKeyUploadedAt: timestamp('public_key_uploaded_at', { withTimezone: true }),
  lastPingAt: timestamp('last_ping_at', { withTimezone: true }),
  isEnabled: boolean('is_enabled').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const ctwaCampaigns = pgTable('ctwa_campaigns', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 150 }).notNull(),
  platform: varchar('platform', { length: 40 }).notNull().default('meta_ads'),
  adCode: varchar('ad_code', { length: 100 }).notNull(),
  metaAdId: varchar('meta_ad_id', { length: 120 }),
  triggerKeyword: text('trigger_keyword'),
  autoTag: varchar('auto_tag', { length: 80 }).notNull(),
  channelId: uuid('channel_id').references(() => waChannels.id, { onDelete: 'set null' }),
  flowId: uuid('flow_id').references(() => waFlows.id, { onDelete: 'set null' }),
  defaultGreeting: text('default_greeting'),
  assignMode: varchar('assign_mode', { length: 24 }).notNull().default('none'),
  assignedAgentId: uuid('assigned_agent_id').references(() => users.id, { onDelete: 'set null' }),
  assignedAgentIds: uuid('assigned_agent_ids').array().notNull().default([]),
  handoverToHuman: boolean('handover_to_human').notNull().default(false),
  capiAutoLead: boolean('capi_auto_lead').notNull().default(true),
  capiAutoPurchase: boolean('capi_auto_purchase').notNull().default(true),
  capiLeadEventName: varchar('capi_lead_event_name', { length: 64 }).notNull().default('LeadSubmitted'),
  clicksCount: integer('clicks_count').notNull().default(0),
  leadsCount: integer('leads_count').notNull().default(0),
  dealsCount: integer('deals_count').notNull().default(0),
  revenueAmount: bigint('revenue_amount', { mode: 'number' }).notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const ctwaEvents = pgTable('ctwa_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  ctwaCampaignId: uuid('ctwa_campaign_id')
    .notNull()
    .references(() => ctwaCampaigns.id, { onDelete: 'cascade' }),
  contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
  conversationId: uuid('conversation_id').references(() => conversations.id, { onDelete: 'set null' }),
  channelId: uuid('channel_id').references(() => waChannels.id, { onDelete: 'set null' }),
  eventType: varchar('event_type', { length: 32 }).notNull().default('lead'),
  ctwaClid: varchar('ctwa_clid', { length: 255 }),
  sourceId: varchar('source_id', { length: 120 }),
  mediaType: varchar('media_type', { length: 32 }),
  valueAmount: bigint('value_amount', { mode: 'number' }),
  currency: varchar('currency', { length: 8 }),
  referralData: jsonb('referral_data').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const ctwaCapiConfigs = pgTable('ctwa_capi_configs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .unique()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  datasetId: varchar('dataset_id', { length: 100 }),
  pageId: varchar('page_id', { length: 100 }),
  wabaId: varchar('waba_id', { length: 100 }),
  graphApiVersion: varchar('graph_api_version', { length: 16 }).notNull().default('v21.0'),
  encryptedAccessToken: text('encrypted_access_token'),
  encryptedAppSecret: text('encrypted_app_secret'),
  testEventCode: varchar('test_event_code', { length: 80 }),
  isEnabled: boolean('is_enabled').notNull().default(false),
  tokenStatus: varchar('token_status', { length: 24 }).notNull().default('unconfigured'),
  tokenLastError: text('token_last_error'),
  tokenCheckedAt: timestamp('token_checked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const ctwaCapiLogs = pgTable('ctwa_capi_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  ctwaCampaignId: uuid('ctwa_campaign_id').references(() => ctwaCampaigns.id, { onDelete: 'set null' }),
  ctwaEventId: uuid('ctwa_event_id').references(() => ctwaEvents.id, { onDelete: 'set null' }),
  contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
  dealId: uuid('deal_id').references(() => salesDeals.id, { onDelete: 'set null' }),
  eventName: varchar('event_name', { length: 64 }).notNull(),
  eventId: varchar('event_id', { length: 128 }).notNull(),
  ctwaClid: varchar('ctwa_clid', { length: 255 }),
  valueAmount: bigint('value_amount', { mode: 'number' }),
  currency: varchar('currency', { length: 8 }).default('IDR'),
  status: varchar('status', { length: 24 }).notNull().default('queued'),
  httpStatus: integer('http_status'),
  attempts: integer('attempts').notNull().default(0),
  fbtraceId: varchar('fbtrace_id', { length: 120 }),
  requestPayload: jsonb('request_payload').$type<Record<string, unknown>>().notNull().default({}),
  responseBody: jsonb('response_body').$type<Record<string, unknown> | null>(),
  errorMessage: text('error_message'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});


export const omnichannelConnectors = pgTable('omnichannel_connectors', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  channelType: varchar('channel_type', { length: 40 }).notNull(),
  name: varchar('name', { length: 150 }).notNull(),
  channelId: uuid('channel_id').references(() => waChannels.id, { onDelete: 'set null' }),
  publicKey: varchar('public_key', { length: 100 }),
  config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
  isActive: boolean('is_active').notNull().default(true),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});


export interface WorkflowActionStep {
  id?: string;
  label?: string;
  type:
    | 'add_tag'
    | 'remove_tag'
    | 'update_contact_field'
    | 'set_ticket_priority'
    | 'assign_agent'
    | 'create_deal'
    | 'send_whatsapp'
    | 'call_webhook'
    | 'delay'
    | 'condition'
    | 'add_loyalty_points'
    | 'redeem_loyalty_points';
  config: Record<string, unknown>;
  thenActions?: WorkflowActionStep[];
  elseActions?: WorkflowActionStep[];
}

export interface WorkflowExitCondition {
  type: 'on_contact_reply' | 'on_order_paid' | 'on_tag_added' | 'on_handover' | 'on_opt_out';
  tag?: string;
}

export interface WorkflowQuietHoursSettings {
  enabled?: boolean;
  useTenantHours?: boolean;
  startHour?: number;
  endHour?: number;
  workDays?: number[];
}

export interface WorkflowSettings {
  allowReEntry?: boolean;
  reEntryCooldownMinutes?: number;
  maxExecutionsPerContact?: number;
  quietHours?: WorkflowQuietHoursSettings;
}

export const automationWorkflows = pgTable('automation_workflows', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 150 }).notNull(),
  description: text('description'),
  triggerType: varchar('trigger_type', { length: 50 }).notNull(),
  triggerConfig: jsonb('trigger_config').$type<Record<string, unknown>>().notNull().default({}),
  actions: jsonb('actions').$type<WorkflowActionStep[]>().notNull().default([]),
  exitConditions: jsonb('exit_conditions').$type<WorkflowExitCondition[]>().notNull().default([]),
  settings: jsonb('settings').$type<WorkflowSettings>().notNull().default({}),
  encryptedSecrets: text('encrypted_secrets'),
  webhookTokenHash: varchar('webhook_token_hash', { length: 128 }),
  encryptedWebhookToken: text('encrypted_webhook_token'),
  runsCount: integer('runs_count').notNull().default(0),
  lastRunAt: timestamp('last_run_at', { withTimezone: true }),
  isActive: boolean('is_active').notNull().default(true),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const automationWorkflowLogs = pgTable('automation_workflow_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  workflowId: uuid('workflow_id')
    .notNull()
    .references(() => automationWorkflows.id, { onDelete: 'cascade' }),
  contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
  status: varchar('status', { length: 24 }).notNull().default('success'),
  summary: text('summary'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const workflowExecutions = pgTable('workflow_executions', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  workflowId: uuid('workflow_id')
    .notNull()
    .references(() => automationWorkflows.id, { onDelete: 'cascade' }),
  contactId: uuid('contact_id')
    .notNull()
    .references(() => contacts.id, { onDelete: 'cascade' }),
  conversationId: uuid('conversation_id').references(() => conversations.id, { onDelete: 'set null' }),
  channelId: uuid('channel_id').references(() => waChannels.id, { onDelete: 'set null' }),
  triggerType: varchar('trigger_type', { length: 50 }).notNull(),
  triggerPayload: jsonb('trigger_payload').$type<Record<string, unknown>>().notNull().default({}),
  status: varchar('status', { length: 24 }).notNull().default('queued'),
  exitReason: text('exit_reason'),
  currentStepPath: jsonb('current_step_path').$type<Array<Record<string, unknown>>>().notNull().default([]),
  contextData: jsonb('context_data').$type<Record<string, unknown>>().notNull().default({}),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  lockedBy: varchar('locked_by', { length: 100 }),
  attemptCount: integer('attempt_count').notNull().default(0),
  executionDepth: integer('execution_depth').notNull().default(0),
  visitedWorkflowIds: uuid('visited_workflow_ids').array().notNull().default([]),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const workflowExecutionSteps = pgTable('workflow_execution_steps', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  executionId: uuid('execution_id')
    .notNull()
    .references(() => workflowExecutions.id, { onDelete: 'cascade' }),
  workflowId: uuid('workflow_id')
    .notNull()
    .references(() => automationWorkflows.id, { onDelete: 'cascade' }),
  contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
  stepId: varchar('step_id', { length: 100 }).notNull(),
  stepType: varchar('step_type', { length: 50 }).notNull(),
  stepLabel: varchar('step_label', { length: 160 }),
  idempotencyKey: varchar('idempotency_key', { length: 200 }).notNull(),
  status: varchar('status', { length: 24 }).notNull().default('waiting'),
  waitReason: varchar('wait_reason', { length: 40 }),
  providerMessageId: varchar('provider_message_id', { length: 128 }),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
  executedAt: timestamp('executed_at', { withTimezone: true }),
  durationMs: integer('duration_ms'),
  inputSummary: jsonb('input_summary').$type<Record<string, unknown>>().notNull().default({}),
  outputSummary: jsonb('output_summary').$type<Record<string, unknown>>().notNull().default({}),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});


export const commerceProducts = pgTable('commerce_products', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  sku: varchar('sku', { length: 80 }),
  name: varchar('name', { length: 200 }).notNull(),
  description: text('description'),
  category: varchar('category', { length: 100 }),
  priceAmount: bigint('price_amount', { mode: 'number' }).notNull().default(0),
  compareAtPrice: bigint('compare_at_price', { mode: 'number' }),
  stockQty: integer('stock_qty').notNull().default(0),
  variants: jsonb('variants')
    .$type<Array<{ sku: string; label: string; priceAmount: number; stockQty: number }>>()
    .notNull()
    .default([]),
  waCatalogRetailerId: varchar('wa_catalog_retailer_id', { length: 120 }),
  imageUrl: text('image_url'),
  source: varchar('source', { length: 24 }).notNull().default('manual'),
  erpProductId: integer('erp_product_id'),
  erpProductCode: varchar('erp_product_code', { length: 80 }),
  erpMinStock: integer('erp_min_stock'),
  erpPricelists: jsonb('erp_pricelists')
    .$type<Array<{ minQty: number; price: number; discountPct?: number; isActive?: boolean }>>()
    .notNull()
    .default([]),
  erpSyncedAt: timestamp('erp_synced_at', { withTimezone: true }),
  isActive: boolean('is_active').notNull().default(true),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const commerceOrders = pgTable('commerce_orders', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  orderCode: varchar('order_code', { length: 40 }).notNull(),
  idempotencyKey: varchar('idempotency_key', { length: 120 }),
  contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
  channelId: uuid('channel_id').references(() => waChannels.id, { onDelete: 'set null' }),
  customerName: varchar('customer_name', { length: 150 }),
  customerPhone: varchar('customer_phone', { length: 32 }).notNull(),
  items: jsonb('items')
    .$type<Array<{ productId?: string; sku?: string; variantSku?: string; name: string; qty: number; price: number }>>()
    .notNull()
    .default([]),
  subtotalAmount: bigint('subtotal_amount', { mode: 'number' }).notNull().default(0),
  discountAmount: bigint('discount_amount', { mode: 'number' }).notNull().default(0),
  shippingAmount: bigint('shipping_amount', { mode: 'number' }).notNull().default(0),
  taxRateBps: integer('tax_rate_bps').notNull().default(0),
  taxAmount: bigint('tax_amount', { mode: 'number' }).notNull().default(0),
  totalAmount: bigint('total_amount', { mode: 'number' }).notNull().default(0),
  voucherCode: varchar('voucher_code', { length: 60 }),
  currency: varchar('currency', { length: 8 }).notNull().default('IDR'),
  pointsEarned: integer('points_earned').notNull().default(0),
  paymentStatus: varchar('payment_status', { length: 32 }).notNull().default('unpaid'),
  paymentProvider: varchar('payment_provider', { length: 32 }),
  paymentUrl: text('payment_url'),
  paymentExternalId: varchar('payment_external_id', { length: 128 }),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  orderStatus: varchar('order_status', { length: 32 }).notNull().default('pending'),
  shippingCourier: varchar('shipping_courier', { length: 80 }),
  trackingNumber: varchar('tracking_number', { length: 120 }),
  shippedAt: timestamp('shipped_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  stockReleasedAt: timestamp('stock_released_at', { withTimezone: true }),
  abandonedReminderSentAt: timestamp('abandoned_reminder_sent_at', { withTimezone: true }),
  erpSoNumber: varchar('erp_so_number', { length: 80 }),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const commerceVouchers = pgTable('commerce_vouchers', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  code: varchar('code', { length: 60 }).notNull(),
  name: varchar('name', { length: 150 }).notNull(),
  discountType: varchar('discount_type', { length: 16 }).notNull().default('fixed'),
  discountValue: bigint('discount_value', { mode: 'number' }).notNull().default(0),
  maxDiscountAmount: bigint('max_discount_amount', { mode: 'number' }),
  minOrderAmount: bigint('min_order_amount', { mode: 'number' }).notNull().default(0),
  usageLimit: integer('usage_limit'),
  usedCount: integer('used_count').notNull().default(0),
  startsAt: timestamp('starts_at', { withTimezone: true }),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  isActive: boolean('is_active').notNull().default(true),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const commercePaymentConfigs = pgTable('commerce_payment_configs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .unique()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  provider: varchar('provider', { length: 32 }).notNull().default('manual'),
  isSandbox: boolean('is_sandbox').notNull().default(true),
  isEnabled: boolean('is_enabled').notNull().default(false),
  merchantId: varchar('merchant_id', { length: 120 }),
  encryptedServerKey: text('encrypted_server_key'),
  encryptedClientKey: text('encrypted_client_key'),
  encryptedWebhookSecret: text('encrypted_webhook_secret'),
  defaultExpiryMinutes: integer('default_expiry_minutes').notNull().default(1440),
  abandonedReminderMinutes: integer('abandoned_reminder_minutes').notNull().default(60),
  defaultTaxRateBps: integer('default_tax_rate_bps').notNull().default(0),
  autoNotifyWa: boolean('auto_notify_wa').notNull().default(true),
  erpAutoSync: boolean('erp_auto_sync').notNull().default(false),
  erpSyncIntervalMinutes: integer('erp_sync_interval_minutes').notNull().default(60),
  erpLastSyncAt: timestamp('erp_last_sync_at', { withTimezone: true }),
  erpLastSyncSummary: jsonb('erp_last_sync_summary').$type<Record<string, unknown> | null>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const commercePaymentEvents = pgTable('commerce_payment_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  provider: varchar('provider', { length: 32 }).notNull(),
  externalEventId: varchar('external_event_id', { length: 160 }).notNull(),
  orderId: uuid('order_id').references(() => commerceOrders.id, { onDelete: 'set null' }),
  orderCode: varchar('order_code', { length: 40 }),
  eventStatus: varchar('event_status', { length: 32 }).notNull(),
  signatureValid: boolean('signature_valid').notNull().default(false),
  amount: bigint('amount', { mode: 'number' }),
  rawPayload: jsonb('raw_payload').$type<Record<string, unknown>>().notNull().default({}),
  processedAt: timestamp('processed_at', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const loyaltyRewards = pgTable('loyalty_rewards', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  title: varchar('title', { length: 150 }).notNull(),
  description: text('description'),
  rewardType: varchar('reward_type', { length: 32 }).notNull().default('voucher_discount'),
  discountType: varchar('discount_type', { length: 16 }),
  discountValue: bigint('discount_value', { mode: 'number' }),
  minOrderAmount: bigint('min_order_amount', { mode: 'number' }).notNull().default(0),
  minTier: varchar('min_tier', { length: 32 }).notNull().default('Silver'),
  maxPerContact: integer('max_per_contact'),
  validDays: integer('valid_days').notNull().default(30),
  productId: uuid('product_id').references(() => commerceProducts.id, { onDelete: 'set null' }),
  autoGenerateVoucher: boolean('auto_generate_voucher').notNull().default(true),
  pointsRequired: integer('points_required').notNull().default(100),
  voucherCode: varchar('voucher_code', { length: 60 }),
  stockQty: integer('stock_qty').notNull().default(100),
  isActive: boolean('is_active').notNull().default(true),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const loyaltyTransactions = pgTable('loyalty_transactions', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  contactId: uuid('contact_id')
    .notNull()
    .references(() => contacts.id, { onDelete: 'cascade' }),
  pointsDelta: integer('points_delta').notNull(),
  txType: varchar('tx_type', { length: 32 }).notNull(),
  referenceId: uuid('reference_id'),
  idempotencyKey: varchar('idempotency_key', { length: 160 }),
  balanceAfter: integer('balance_after'),
  remainingPoints: integer('remaining_points').notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  expiredAt: timestamp('expired_at', { withTimezone: true }),
  expiryWarned7dAt: timestamp('expiry_warned_7d_at', { withTimezone: true }),
  expiryWarned3dAt: timestamp('expiry_warned_3d_at', { withTimezone: true }),
  source: varchar('source', { length: 32 }).notNull().default('crm'),
  externalReference: varchar('external_reference', { length: 120 }),
  actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const loyaltyProgramConfigs = pgTable('loyalty_program_configs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .unique()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  isEnabled: boolean('is_enabled').notNull().default(true),
  currencyPerPoint: integer('currency_per_point').notNull().default(10000),
  pointsPerUnit: integer('points_per_unit').notNull().default(1),
  minOrderAmountForPoints: bigint('min_order_amount_for_points', { mode: 'number' })
    .notNull()
    .default(0),
  signupBonusPoints: integer('signup_bonus_points').notNull().default(0),
  birthdayBonusPoints: integer('birthday_bonus_points').notNull().default(0),
  interactionBonusPoints: integer('interaction_bonus_points').notNull().default(0),
  pointExpiryDays: integer('point_expiry_days').default(365),
  tierEvaluationMode: varchar('tier_evaluation_mode', { length: 24 })
    .notNull()
    .default('lifetime_points'),
  tiers: jsonb('tiers')
    .$type<Array<{ code: string; label: string; minThreshold: number; multiplier: number }>>()
    .notNull()
    .default([
      { code: 'Silver', label: 'Silver', minThreshold: 0, multiplier: 1 },
      { code: 'Gold', label: 'Gold', minThreshold: 500, multiplier: 1.25 },
      { code: 'Platinum', label: 'Platinum', minThreshold: 2000, multiplier: 1.5 },
    ]),
  notifyOnEarn: boolean('notify_on_earn').notNull().default(true),
  notifyOnTierUp: boolean('notify_on_tier_up').notNull().default(true),
  notifyOnRedeem: boolean('notify_on_redeem').notNull().default(true),
  notifyExpiryWarningDays: jsonb('notify_expiry_warning_days')
    .$type<number[]>()
    .notNull()
    .default([7, 3]),
  notifyDailyLimitPerContact: integer('notify_daily_limit_per_contact').notNull().default(3),
  erpAutoSyncSalesOrders: boolean('erp_auto_sync_sales_orders').notNull().default(false),
  erpSyncIntervalMinutes: integer('erp_sync_interval_minutes').notNull().default(60),
  erpSyncLookbackDays: integer('erp_sync_lookback_days').notNull().default(7),
  erpLastSyncAt: timestamp('erp_last_sync_at', { withTimezone: true }),
  erpLastSyncSummary: jsonb('erp_last_sync_summary').$type<Record<string, unknown> | null>(),
  externalWebhookEnabled: boolean('external_webhook_enabled').notNull().default(false),
  externalWebhookUrl: text('external_webhook_url'),
  encryptedWebhookSecret: text('encrypted_webhook_secret'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const loyaltyRedemptions = pgTable('loyalty_redemptions', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  contactId: uuid('contact_id')
    .notNull()
    .references(() => contacts.id, { onDelete: 'cascade' }),
  rewardId: uuid('reward_id').references(() => loyaltyRewards.id, { onDelete: 'set null' }),
  transactionId: uuid('transaction_id').references(() => loyaltyTransactions.id, {
    onDelete: 'set null',
  }),
  idempotencyKey: varchar('idempotency_key', { length: 160 }),
  pointsSpent: integer('points_spent').notNull(),
  rewardTitle: varchar('reward_title', { length: 150 }).notNull(),
  rewardType: varchar('reward_type', { length: 32 }).notNull().default('voucher_discount'),
  voucherCode: varchar('voucher_code', { length: 80 }),
  commerceVoucherId: uuid('commerce_voucher_id').references(() => commerceVouchers.id, {
    onDelete: 'set null',
  }),
  status: varchar('status', { length: 24 }).notNull().default('issued'),
  source: varchar('source', { length: 32 }).notNull().default('crm'),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  fulfilledAt: timestamp('fulfilled_at', { withTimezone: true }),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const loyaltySyncLogs = pgTable('loyalty_sync_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  direction: varchar('direction', { length: 16 }).notNull(),
  systemType: varchar('system_type', { length: 32 }).notNull(),
  eventType: varchar('event_type', { length: 48 }).notNull(),
  contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
  referenceCode: varchar('reference_code', { length: 120 }),
  idempotencyKey: varchar('idempotency_key', { length: 160 }),
  status: varchar('status', { length: 24 }).notNull().default('success'),
  httpStatus: integer('http_status'),
  errorMessage: text('error_message'),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});


export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  actorEmail: varchar('actor_email', { length: 255 }),
  action: varchar('action', { length: 100 }).notNull(),
  targetType: varchar('target_type', { length: 60 }),
  targetId: varchar('target_id', { length: 100 }),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const tenantAiProfiles = pgTable('tenant_ai_profiles', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .unique()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  advisorEnabled: boolean('advisor_enabled').notNull().default(false),
  onboardingDismissed: boolean('onboarding_dismissed').notNull().default(false),
  industry: text('industry'),
  businessModel: varchar('business_model', { length: 16 }).notNull().default('B2C'),
  flagshipProducts: text('flagship_products'),
  reorderCycleDays: integer('reorder_cycle_days').notNull().default(30),
  priorityGoals: jsonb('priority_goals').$type<string[]>().notNull().default(['repeat_order', 'cold_leads']),
  brandTone: varchar('brand_tone', { length: 16 }).notNull().default('warm'),
  businessGuardrails: text('business_guardrails'),
  analysisSchedule: varchar('analysis_schedule', { length: 24 }).notNull().default('daily_morning'),
  timezone: varchar('timezone', { length: 64 }).notNull().default('Asia/Jakarta'),
  nightlyAnalysisTime: varchar('nightly_analysis_time', { length: 5 }).notNull().default('00:30'),
  morningBriefingTime: varchar('morning_briefing_time', { length: 5 }).notNull().default('07:30'),
  briefingChannelId: uuid('briefing_channel_id').references(() => waChannels.id, {
    onDelete: 'set null',
  }),
  metaBriefingTemplateName: varchar('meta_briefing_template_name', { length: 120 }),
  botDirectiveMode: varchar('bot_directive_mode', { length: 24 })
    .notNull()
    .default('require_approval'),
  enableExternalMarketContext: boolean('enable_external_market_context')
    .notNull()
    .default(false),
  monthlyAdvisorTokenCap: integer('monthly_advisor_token_cap'),
  lastAnalyzedAt: timestamp('last_analyzed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const tenantErpIntegrations = pgTable('tenant_erp_integrations', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .unique()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  provider: varchar('provider', { length: 32 }).notNull().default('syspro_web'),
  baseUrl: text('base_url').notNull(),
  tenantCode: varchar('tenant_code', { length: 64 }).notNull(),
  encryptedApiKey: text('encrypted_api_key').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
  lastHealthStatus: varchar('last_health_status', { length: 24 }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const aiRecommendations = pgTable('ai_recommendations', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  category: varchar('category', { length: 40 }).notNull(),
  priority: varchar('priority', { length: 16 }).notNull().default('medium'),
  targetRole: varchar('target_role', { length: 16 }).notNull().default('manager'),
  assignedUserId: uuid('assigned_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  title: varchar('title', { length: 200 }).notNull(),
  reasoning: text('reasoning').notNull(),
  dataSourceBadges: jsonb('data_source_badges').$type<string[]>().notNull().default([]),
  targetSummary: text('target_summary').notNull(),
  recommendedTiming: text('recommended_timing').notNull(),
  suggestedActionType: varchar('suggested_action_type', { length: 40 }).notNull(),
  suggestedActionPayload: jsonb('suggested_action_payload')
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  signalFingerprint: varchar('signal_fingerprint', { length: 120 }).notNull(),
  status: varchar('status', { length: 24 }).notNull().default('unread'),
  snoozedUntil: timestamp('snoozed_until', { withTimezone: true }),
  toastShownAt: timestamp('toast_shown_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const aiDailyBriefings = pgTable('ai_daily_briefings', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  briefingDate: date('briefing_date').notNull(),
  recipientUserId: uuid('recipient_user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  recipientRole: varchar('recipient_role', { length: 16 }).notNull(),
  erpSalesPersonCode: varchar('erp_sales_person_code', { length: 64 }),
  whatsappMessageText: text('whatsapp_message_text').notNull(),
  structuredSummary: jsonb('structured_summary')
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  deliveryStatus: varchar('delivery_status', { length: 16 }).notNull().default('pending'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  errorReason: text('error_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const aiBotDailyDirectives = pgTable('ai_bot_daily_directives', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  directiveDate: date('directive_date').notNull(),
  botRole: varchar('bot_role', { length: 24 }).notNull(),
  directiveText: text('directive_text').notNull(),
  status: varchar('status', { length: 24 }).notNull().default('pending_approval'),
  approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export interface RecommendedSkuItem {
  productCode: string;
  productName: string;
  category?: string;
  qtyAvailable: number;
  basePrice: number;
  reason?: string;
}

export const partnerOfferRecommendations = pgTable('partner_offer_recommendations', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
  erpPartnerCode: varchar('erp_partner_code', { length: 60 }).notNull(),
  erpSalesPersonCode: varchar('erp_sales_person_code', { length: 60 }),
  rfmSegment: varchar('rfm_segment', { length: 30 }),
  avgReorderCycleDays: integer('avg_reorder_cycle_days'),
  daysSinceLastOrder: integer('days_since_last_order'),
  agingStatus: varchar('aging_status', { length: 20 }).notNull().default('CLEAR'),
  offerType: varchar('offer_type', { length: 30 }).notNull(),
  priorityScore: integer('priority_score').notNull().default(0),
  recommendedSkus: jsonb('recommended_skus')
    .$type<RecommendedSkuItem[]>()
    .notNull()
    .default([]),
  reasoningSummary: text('reasoning_summary'),
  suggestedMessage: text('suggested_message'),
  status: varchar('status', { length: 20 }).notNull().default('active'),
  generatedAt: timestamp('generated_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
});

export interface SegmentRuleDef {
  field: string;
  operator: 'eq' | 'neq' | 'contains' | 'not_contains' | 'gte' | 'lte' | 'is_empty' | 'not_empty';
  value?: string | number | boolean;
}

export interface ImportJobErrorSample {
  rowNumber: number;
  rawPhone?: string;
  reason: string;
}

export const contactCustomFields = pgTable('contact_custom_fields', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  fieldKey: varchar('field_key', { length: 64 }).notNull(),
  label: varchar('label', { length: 120 }).notNull(),
  fieldType: varchar('field_type', { length: 24 }).notNull().default('text'),
  options: jsonb('options').$type<string[]>().notNull().default([]),
  isRequired: boolean('is_required').notNull().default(false),
  defaultValue: text('default_value'),
  sortOrder: integer('sort_order').notNull().default(0),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const contactSegments = pgTable('contact_segments', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 120 }).notNull(),
  description: text('description'),
  matchMode: varchar('match_mode', { length: 8 }).notNull().default('all'),
  rules: jsonb('rules').$type<SegmentRuleDef[]>().notNull().default([]),
  createdBy: uuid('created_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const contactNotes = pgTable('contact_notes', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  contactId: uuid('contact_id')
    .notNull()
    .references(() => contacts.id, { onDelete: 'cascade' }),
  authorUserId: uuid('author_user_id').references(() => users.id, { onDelete: 'set null' }),
  authorName: varchar('author_name', { length: 150 }).notNull(),
  content: text('content').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const contactImportJobs = pgTable('contact_import_jobs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  jobType: varchar('job_type', { length: 24 }).notNull().default('import'),
  status: varchar('status', { length: 24 }).notNull().default('queued'),
  fileName: varchar('file_name', { length: 255 }),
  filePath: text('file_path'),
  duplicateStrategy: varchar('duplicate_strategy', { length: 16 }).notNull().default('update'),
  targetGroup: varchar('target_group', { length: 120 }),
  columnMapping: jsonb('column_mapping').$type<Record<string, string>>().notNull().default({}),
  filterSnapshot: jsonb('filter_snapshot').$type<Record<string, unknown>>().notNull().default({}),
  totalRows: integer('total_rows').notNull().default(0),
  processedRows: integer('processed_rows').notNull().default(0),
  createdCount: integer('created_count').notNull().default(0),
  updatedCount: integer('updated_count').notNull().default(0),
  skippedCount: integer('skipped_count').notNull().default(0),
  failedCount: integer('failed_count').notNull().default(0),
  errorSamples: jsonb('error_samples').$type<ImportJobErrorSample[]>().notNull().default([]),
  resultFilePath: text('result_file_path'),
  errorMessage: text('error_message'),
  createdBy: uuid('created_by'),
  startedAt: timestamp('started_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});


export const analyticsDailySummary = pgTable('analytics_daily_summary', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  summaryDate: date('summary_date').notNull(),
  channelKey: varchar('channel_key', { length: 40 }).notNull().default('all'),
  agentKey: varchar('agent_key', { length: 40 }).notNull().default('all'),
  inboundCount: integer('inbound_count').notNull().default(0),
  outboundCount: integer('outbound_count').notNull().default(0),
  aiReplyCount: integer('ai_reply_count').notNull().default(0),
  humanReplyCount: integer('human_reply_count').notNull().default(0),
  conversationsOpened: integer('conversations_opened').notNull().default(0),
  conversationsResolved: integer('conversations_resolved').notNull().default(0),
  escalatedHandoverCount: integer('escalated_handover_count').notNull().default(0),
  aiDeflectedCount: integer('ai_deflected_count').notNull().default(0),
  frtSumSeconds: bigint('frt_sum_seconds', { mode: 'number' }).notNull().default(0),
  frtMeasuredCount: integer('frt_measured_count').notNull().default(0),
  botFrtSumSeconds: bigint('bot_frt_sum_seconds', { mode: 'number' }).notNull().default(0),
  botFrtMeasuredCount: integer('bot_frt_measured_count').notNull().default(0),
  artSumSeconds: bigint('art_sum_seconds', { mode: 'number' }).notNull().default(0),
  artMeasuredCount: integer('art_measured_count').notNull().default(0),
  resolutionSumSeconds: bigint('resolution_sum_seconds', { mode: 'number' }).notNull().default(0),
  resolutionMeasuredCount: integer('resolution_measured_count').notNull().default(0),
  slaMetCount: integer('sla_met_count').notNull().default(0),
  slaBreachCount: integer('sla_breach_count').notNull().default(0),
  csatSum: integer('csat_sum').notNull().default(0),
  csatCount: integer('csat_count').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const analyticsHourlySummary = pgTable('analytics_hourly_summary', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  bucketHour: timestamp('bucket_hour', { withTimezone: true }).notNull(),
  channelKey: varchar('channel_key', { length: 40 }).notNull().default('all'),
  inboundCount: integer('inbound_count').notNull().default(0),
  outboundCount: integer('outbound_count').notNull().default(0),
  aiReplyCount: integer('ai_reply_count').notNull().default(0),
  humanReplyCount: integer('human_reply_count').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const reportExportJobs = pgTable('report_export_jobs', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
  roleScope: varchar('role_scope', { length: 16 }).notNull(),
  reportType: varchar('report_type', { length: 40 }).notNull(),
  format: varchar('format', { length: 16 }).notNull(),
  status: varchar('status', { length: 24 }).notNull().default('queued'),
  fileName: varchar('file_name', { length: 255 }),
  resultFilePath: text('result_file_path'),
  rowCount: integer('row_count').notNull().default(0),
  filters: jsonb('filters').$type<Record<string, unknown>>().notNull().default({}),
  errorMessage: text('error_message'),
  startedAt: timestamp('started_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
