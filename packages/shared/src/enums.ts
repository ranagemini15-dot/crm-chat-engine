export enum EngineType {
  WHATSAPP_CLOUD = 'WHATSAPP_CLOUD',
  WHATSAPP_BAILEYS = 'WHATSAPP_BAILEYS',
}

export enum RoutingPurpose {
  MARKETING_BROADCAST = 'MARKETING_BROADCAST',
  TRANSACTIONAL_OTP = 'TRANSACTIONAL_OTP',
  EXTERNAL_TRANSACTIONAL = 'EXTERNAL_TRANSACTIONAL',
  SALES_CONVERSATION = 'SALES_CONVERSATION',
  CS_SUPPORT = 'CS_SUPPORT',
}

export enum BotRole {
  ROUTER = 'router',
  BOT_SALES = 'bot_sales',
  BOT_MARKETING = 'bot_marketing',
  BOT_CS = 'bot_cs',
}

export enum ActiveHandler {
  BOT_SALES = 'bot_sales',
  BOT_MARKETING = 'bot_marketing',
  BOT_CS = 'bot_cs',
  HUMAN = 'human',
}

export enum ChannelStatus {
  CONNECTED = 'open',
  CONNECTING = 'connecting',
  QR_PENDING = 'qr_pending',
  RATE_LIMITED = 'rate_limited',
  DISCONNECTED = 'close',
}

export enum CampaignStatus {
  DRAFT = 'draft',
  SCHEDULED = 'scheduled',
  RUNNING = 'running',
  PAUSED = 'paused',
  COMPLETED = 'completed',
  COMPLETED_WITH_ERRORS = 'completed_with_errors',
  FAILED = 'failed',
}

export enum BroadcastLogStatus {
  PENDING = 'pending',
  SENT = 'sent',
  DELIVERED = 'delivered',
  READ = 'read',
  REPLIED = 'replied',
  CTA_CLICKED = 'cta_clicked',
  FAILED = 'failed',
}

export enum UserRole {
  OWNER = 'owner',
  ADMIN = 'admin',
  AGENT = 'agent',
}

export enum MessageDirection {
  INBOUND = 'inbound',
  OUTBOUND = 'outbound',
}
