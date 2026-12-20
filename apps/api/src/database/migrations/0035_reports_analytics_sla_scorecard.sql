-- Migration 0035: Reports Analytics, Composite Indexes, Business-Hours SLA, CSAT, Summary Tables & Export Jobs

-- 1. Tenants SLA & Business Hours config
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS sla_config JSONB;

-- 2. Messages attribution (human agent sender tracking)
ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS sender_user_id UUID REFERENCES users(id) ON DELETE SET NULL;

-- 3. Conversations SLA lifecycle & CSAT columns
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS first_inbound_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS first_bot_reply_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS handover_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS first_human_reply_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS first_human_agent_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS frt_business_seconds INTEGER,
  ADD COLUMN IF NOT EXISTS bot_frt_seconds INTEGER,
  ADD COLUMN IF NOT EXISTS art_business_seconds INTEGER,
  ADD COLUMN IF NOT EXISTS resolution_business_seconds INTEGER,
  ADD COLUMN IF NOT EXISTS sla_breached BOOLEAN,
  ADD COLUMN IF NOT EXISTS sla_computed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS csat_score SMALLINT,
  ADD COLUMN IF NOT EXISTS csat_comment TEXT,
  ADD COLUMN IF NOT EXISTS csat_rated_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'conversations_csat_score_range_chk'
  ) THEN
    ALTER TABLE conversations
      ADD CONSTRAINT conversations_csat_score_range_chk
      CHECK (csat_score IS NULL OR (csat_score >= 1 AND csat_score <= 5));
  END IF;
END
$$;

-- 4. Composite Indexes for High-Volume Analytics (Anti-Timeout)
CREATE INDEX IF NOT EXISTS idx_messages_tenant_created
  ON messages (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_tenant_channel_created
  ON messages (tenant_id, channel_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_tenant_dir_sender_created
  ON messages (tenant_id, direction, sender_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_tenant_conv_sla
  ON messages (tenant_id, conversation_id, direction, sender_type, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_messages_tenant_sender_user
  ON messages (tenant_id, sender_user_id, created_at DESC)
  WHERE sender_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_tenant_created
  ON conversations (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_conversations_tenant_agent_status_created
  ON conversations (tenant_id, assigned_agent_id, ticket_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_conversations_tenant_channel_created
  ON conversations (tenant_id, channel_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_conversations_tenant_resolved
  ON conversations (tenant_id, resolved_at DESC)
  WHERE resolved_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_tenant_sla_pending
  ON conversations (tenant_id, updated_at DESC)
  WHERE sla_computed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_broadcast_logs_tenant_status_created
  ON broadcast_logs (tenant_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_broadcast_logs_tenant_channel_created
  ON broadcast_logs (tenant_id, channel_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_broadcast_campaigns_tenant_created
  ON broadcast_campaigns (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sales_deals_tenant_stage_created
  ON sales_deals (tenant_id, stage, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_commerce_orders_tenant_payment_created
  ON commerce_orders (tenant_id, payment_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_commerce_orders_tenant_erp_so
  ON commerce_orders (tenant_id, created_at DESC)
  WHERE erp_so_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ctwa_events_tenant_type_created
  ON ctwa_events (tenant_id, event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wa_flow_submissions_tenant_created
  ON wa_flow_submissions (tenant_id, created_at DESC);

-- 5. Pre-Aggregated Daily Summary Table (Multi-Tenant + RLS)
CREATE TABLE IF NOT EXISTS analytics_daily_summary (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  summary_date DATE NOT NULL,
  channel_key VARCHAR(40) NOT NULL DEFAULT 'all',
  agent_key VARCHAR(40) NOT NULL DEFAULT 'all',
  inbound_count INTEGER NOT NULL DEFAULT 0,
  outbound_count INTEGER NOT NULL DEFAULT 0,
  ai_reply_count INTEGER NOT NULL DEFAULT 0,
  human_reply_count INTEGER NOT NULL DEFAULT 0,
  conversations_opened INTEGER NOT NULL DEFAULT 0,
  conversations_resolved INTEGER NOT NULL DEFAULT 0,
  escalated_handover_count INTEGER NOT NULL DEFAULT 0,
  ai_deflected_count INTEGER NOT NULL DEFAULT 0,
  frt_sum_seconds BIGINT NOT NULL DEFAULT 0,
  frt_measured_count INTEGER NOT NULL DEFAULT 0,
  bot_frt_sum_seconds BIGINT NOT NULL DEFAULT 0,
  bot_frt_measured_count INTEGER NOT NULL DEFAULT 0,
  art_sum_seconds BIGINT NOT NULL DEFAULT 0,
  art_measured_count INTEGER NOT NULL DEFAULT 0,
  resolution_sum_seconds BIGINT NOT NULL DEFAULT 0,
  resolution_measured_count INTEGER NOT NULL DEFAULT 0,
  sla_met_count INTEGER NOT NULL DEFAULT 0,
  sla_breach_count INTEGER NOT NULL DEFAULT 0,
  csat_sum INTEGER NOT NULL DEFAULT 0,
  csat_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, summary_date, channel_key, agent_key)
);

CREATE INDEX IF NOT EXISTS idx_analytics_daily_tenant_date
  ON analytics_daily_summary (tenant_id, summary_date DESC, channel_key, agent_key);

-- 6. Pre-Aggregated Hourly Summary Table (Multi-Tenant + RLS)
CREATE TABLE IF NOT EXISTS analytics_hourly_summary (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bucket_hour TIMESTAMPTZ NOT NULL,
  channel_key VARCHAR(40) NOT NULL DEFAULT 'all',
  inbound_count INTEGER NOT NULL DEFAULT 0,
  outbound_count INTEGER NOT NULL DEFAULT 0,
  ai_reply_count INTEGER NOT NULL DEFAULT 0,
  human_reply_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, bucket_hour, channel_key)
);

CREATE INDEX IF NOT EXISTS idx_analytics_hourly_tenant_bucket
  ON analytics_hourly_summary (tenant_id, bucket_hour DESC, channel_key);

-- 7. Async Report Export Jobs Table (Anti-OOM Streaming / Worker)
CREATE TABLE IF NOT EXISTS report_export_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  role_scope VARCHAR(16) NOT NULL,
  report_type VARCHAR(40) NOT NULL,
  format VARCHAR(16) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'queued',
  file_name VARCHAR(255),
  result_file_path TEXT,
  row_count INTEGER NOT NULL DEFAULT 0,
  filters JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_report_export_jobs_tenant_created
  ON report_export_jobs (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_report_export_jobs_expiry
  ON report_export_jobs (expires_at)
  WHERE expires_at IS NOT NULL;

-- 8. Row-Level Security (RLS) & App Role Grants
DO $$
DECLARE
  tbl TEXT;
  new_tables TEXT[] := ARRAY[
    'analytics_daily_summary',
    'analytics_hourly_summary',
    'report_export_jobs'
  ];
BEGIN
  FOREACH tbl IN ARRAY new_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I
       USING (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid)
       WITH CHECK (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid)',
      tbl
    );
  END LOOP;

  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      analytics_daily_summary,
      analytics_hourly_summary,
      report_export_jobs
    TO crm_app;
  END IF;
END
$$;
