-- Migration 0030: CTWA First/Last-Touch Attribution, ctwa_clid Idempotency, Auto-Assign Routing & Meta Conversions API (CAPI)
-- Strictly additive & backward-compatible with Evolution API (Baileys & WhatsApp Cloud API).

-- 1. Auto-assign routing & Meta CAPI toggles on ctwa_campaigns
ALTER TABLE ctwa_campaigns
  ADD COLUMN IF NOT EXISTS meta_ad_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS assign_mode VARCHAR(24) NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS assigned_agent_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_agent_ids UUID[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS handover_to_human BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS capi_auto_lead BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS capi_auto_purchase BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS capi_lead_event_name VARCHAR(64) NOT NULL DEFAULT 'LeadSubmitted';

CREATE INDEX IF NOT EXISTS idx_ctwa_campaigns_tenant_active
  ON ctwa_campaigns (tenant_id, is_active)
  WHERE deleted_at IS NULL;

-- 2. ctwa_clid idempotency & conversion value tracking on ctwa_events
ALTER TABLE ctwa_events
  ADD COLUMN IF NOT EXISTS ctwa_clid VARCHAR(255),
  ADD COLUMN IF NOT EXISTS conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS media_type VARCHAR(32),
  ADD COLUMN IF NOT EXISTS value_amount BIGINT,
  ADD COLUMN IF NOT EXISTS currency VARCHAR(8);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ctwa_events_idempotent_clid
  ON ctwa_events (tenant_id, ctwa_clid, event_type)
  WHERE ctwa_clid IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ctwa_events_contact_created
  ON ctwa_events (tenant_id, contact_id, created_at DESC);

-- 3. First-Touch & Last-Touch attribution on contacts and conversations
ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS first_touch_attribution JSONB,
  ADD COLUMN IF NOT EXISTS last_touch_attribution JSONB;

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS ctwa_campaign_id UUID REFERENCES ctwa_campaigns(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ctwa_attribution JSONB;

CREATE INDEX IF NOT EXISTS idx_conversations_ctwa_campaign
  ON conversations (tenant_id, ctwa_campaign_id)
  WHERE ctwa_campaign_id IS NOT NULL;

-- 4. Update public link lookup function to respect soft delete
CREATE OR REPLACE FUNCTION resolve_ctwa_by_code(p_ad_code VARCHAR)
RETURNS TABLE(
  tenant_id UUID,
  campaign_id UUID,
  channel_phone VARCHAR,
  trigger_keyword TEXT,
  is_active BOOLEAN
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    c.tenant_id,
    c.id AS campaign_id,
    ch.phone_number AS channel_phone,
    c.trigger_keyword,
    c.is_active
  FROM ctwa_campaigns c
  LEFT JOIN wa_channels ch ON ch.id = c.channel_id
  WHERE c.ad_code = p_ad_code
    AND c.deleted_at IS NULL
  LIMIT 1;
$$;

-- 5. Meta Conversions API (CAPI) per-tenant encrypted credentials & token health
CREATE TABLE IF NOT EXISTS ctwa_capi_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  dataset_id VARCHAR(100),
  page_id VARCHAR(100),
  waba_id VARCHAR(100),
  graph_api_version VARCHAR(16) NOT NULL DEFAULT 'v21.0',
  encrypted_access_token TEXT,
  encrypted_app_secret TEXT,
  test_event_code VARCHAR(80),
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  token_status VARCHAR(24) NOT NULL DEFAULT 'unconfigured',
  token_last_error TEXT,
  token_checked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE ctwa_capi_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ctwa_capi_configs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON ctwa_capi_configs;
CREATE POLICY tenant_isolation_policy ON ctwa_capi_configs
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 6. Meta CAPI delivery audit logs
CREATE TABLE IF NOT EXISTS ctwa_capi_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ctwa_campaign_id UUID REFERENCES ctwa_campaigns(id) ON DELETE SET NULL,
  ctwa_event_id UUID REFERENCES ctwa_events(id) ON DELETE SET NULL,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  deal_id UUID REFERENCES sales_deals(id) ON DELETE SET NULL,
  event_name VARCHAR(64) NOT NULL,
  event_id VARCHAR(128) NOT NULL,
  ctwa_clid VARCHAR(255),
  value_amount BIGINT,
  currency VARCHAR(8) DEFAULT 'IDR',
  status VARCHAR(24) NOT NULL DEFAULT 'queued',
  http_status INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0,
  fbtrace_id VARCHAR(120),
  request_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  response_body JSONB,
  error_message TEXT,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ctwa_capi_logs_tenant_created
  ON ctwa_capi_logs (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ctwa_capi_logs_tenant_status
  ON ctwa_capi_logs (tenant_id, status);

CREATE INDEX IF NOT EXISTS idx_ctwa_capi_logs_campaign
  ON ctwa_capi_logs (tenant_id, ctwa_campaign_id)
  WHERE ctwa_campaign_id IS NOT NULL;

ALTER TABLE ctwa_capi_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ctwa_capi_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON ctwa_capi_logs;
CREATE POLICY tenant_isolation_policy ON ctwa_capi_logs
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ctwa_capi_configs, ctwa_capi_logs TO crm_app;
    GRANT EXECUTE ON FUNCTION resolve_ctwa_by_code(VARCHAR) TO crm_app;
  END IF;
END
$$;
