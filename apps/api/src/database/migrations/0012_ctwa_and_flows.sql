-- Migration 0012: Click-to-WhatsApp Ads (CTWA) Attribution & WhatsApp Flows (Form Builder)

CREATE TABLE IF NOT EXISTS wa_flows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  description TEXT,
  trigger_keywords TEXT[] NOT NULL DEFAULT '{}',
  bot_id UUID REFERENCES bot_configs(id) ON DELETE SET NULL,
  mode VARCHAR(32) NOT NULL DEFAULT 'conversational',
  meta_flow_id VARCHAR(120),
  steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  completion_message TEXT NOT NULL DEFAULT 'Terima kasih! Data Anda sudah kami terima dan sedang diproses tim kami.',
  create_deal BOOLEAN NOT NULL DEFAULT TRUE,
  deal_title_template VARCHAR(200) DEFAULT 'Order dari {{name}}',
  auto_tag VARCHAR(80),
  submissions_count INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_flows_tenant ON wa_flows (tenant_id, is_active);

ALTER TABLE wa_flows ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_flows FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON wa_flows;
CREATE POLICY tenant_isolation_policy ON wa_flows
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE TABLE IF NOT EXISTS wa_flow_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  flow_id UUID NOT NULL REFERENCES wa_flows(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  deal_id UUID REFERENCES sales_deals(id) ON DELETE SET NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'completed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_flow_submissions_flow ON wa_flow_submissions (tenant_id, flow_id, created_at DESC);

ALTER TABLE wa_flow_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_flow_submissions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON wa_flow_submissions;
CREATE POLICY tenant_isolation_policy ON wa_flow_submissions
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE TABLE IF NOT EXISTS ctwa_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  platform VARCHAR(40) NOT NULL DEFAULT 'meta_ads',
  ad_code VARCHAR(100) NOT NULL,
  trigger_keyword TEXT,
  auto_tag VARCHAR(80) NOT NULL,
  channel_id UUID REFERENCES wa_channels(id) ON DELETE SET NULL,
  flow_id UUID REFERENCES wa_flows(id) ON DELETE SET NULL,
  default_greeting TEXT,
  clicks_count INTEGER NOT NULL DEFAULT 0,
  leads_count INTEGER NOT NULL DEFAULT 0,
  deals_count INTEGER NOT NULL DEFAULT 0,
  revenue_amount BIGINT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (ad_code)
);

CREATE INDEX IF NOT EXISTS idx_ctwa_campaigns_tenant ON ctwa_campaigns (tenant_id, is_active);

ALTER TABLE ctwa_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE ctwa_campaigns FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON ctwa_campaigns;
CREATE POLICY tenant_isolation_policy ON ctwa_campaigns
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE TABLE IF NOT EXISTS ctwa_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ctwa_campaign_id UUID NOT NULL REFERENCES ctwa_campaigns(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  channel_id UUID REFERENCES wa_channels(id) ON DELETE SET NULL,
  event_type VARCHAR(32) NOT NULL DEFAULT 'lead',
  referral_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ctwa_events_campaign ON ctwa_events (tenant_id, ctwa_campaign_id, created_at DESC);

ALTER TABLE ctwa_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE ctwa_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON ctwa_events;
CREATE POLICY tenant_isolation_policy ON ctwa_events
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS ad_source VARCHAR(150);

-- Security-definer helper for public /ad/:adCode redirect link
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
  LIMIT 1;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE wa_flows TO crm_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE wa_flow_submissions TO crm_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ctwa_campaigns TO crm_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ctwa_events TO crm_app;
    GRANT EXECUTE ON FUNCTION resolve_ctwa_by_code(VARCHAR) TO crm_app;
  END IF;
END
$$;
