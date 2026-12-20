-- Migration 0038: Dashboard Operational Composite Indexes
-- Melengkapi index migrasi 0035 untuk query real-time Dashboard:
-- antrean Active/Unassigned, SLA Alert Monitor, pesan transaksional, kontak aktif,
-- broadcast per channel, order Commerce/SYSPRO per channel, dan CTWA leads per channel.

CREATE INDEX IF NOT EXISTS idx_conversations_tenant_queue_ops
  ON conversations (tenant_id, ticket_status, active_handler, assigned_agent_id, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_conversations_tenant_sla_alert
  ON conversations (tenant_id, ticket_status, sla_breached, first_inbound_at ASC)
  WHERE ticket_status != 'resolved';

CREATE INDEX IF NOT EXISTS idx_external_api_logs_tenant_created_status
  ON external_api_logs (tenant_id, created_at DESC, status);

CREATE INDEX IF NOT EXISTS idx_contacts_tenant_active_created
  ON contacts (tenant_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_broadcast_campaigns_tenant_channel_created
  ON broadcast_campaigns (tenant_id, channel_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_commerce_orders_tenant_channel_pay_created
  ON commerce_orders (tenant_id, channel_id, payment_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ctwa_events_tenant_channel_type_created
  ON ctwa_events (tenant_id, channel_id, event_type, created_at DESC);
