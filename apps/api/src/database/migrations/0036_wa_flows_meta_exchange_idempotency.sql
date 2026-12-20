-- Migration 0036: WhatsApp Flows Meta Data Exchange Encryption, Lifecycle Status & Idempotency

-- 1. Meta Flow lifecycle & schema JSON columns on wa_flows
ALTER TABLE wa_flows
  ADD COLUMN IF NOT EXISTS flow_json JSONB,
  ADD COLUMN IF NOT EXISTS meta_status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN IF NOT EXISTS meta_categories TEXT[] NOT NULL DEFAULT ARRAY['OTHER']::text[],
  ADD COLUMN IF NOT EXISTS data_api_version VARCHAR(16) NOT NULL DEFAULT '3.0',
  ADD COLUMN IF NOT EXISTS meta_validation_errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS meta_preview_url TEXT,
  ADD COLUMN IF NOT EXISTS meta_synced_at TIMESTAMPTZ;

-- 2. Idempotency & cursor pagination columns/indexes on wa_flow_submissions
ALTER TABLE wa_flow_submissions
  ADD COLUMN IF NOT EXISTS wa_message_id VARCHAR(160),
  ADD COLUMN IF NOT EXISTS flow_token VARCHAR(200),
  ADD COLUMN IF NOT EXISTS source VARCHAR(24) NOT NULL DEFAULT 'conversational';

CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_flow_submissions_idempotent_msg
  ON wa_flow_submissions (tenant_id, wa_message_id)
  WHERE wa_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_wa_flow_submissions_cursor
  ON wa_flow_submissions (tenant_id, flow_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_wa_flow_submissions_contact
  ON wa_flow_submissions (tenant_id, contact_id, created_at DESC);

-- 3. Per-tenant Meta WhatsApp Flows encryption & Graph API credentials (strict RLS)
CREATE TABLE IF NOT EXISTS wa_flow_meta_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  waba_id VARCHAR(100),
  phone_number_id VARCHAR(100),
  graph_api_version VARCHAR(16) NOT NULL DEFAULT 'v21.0',
  endpoint_token VARCHAR(96) NOT NULL UNIQUE,
  encrypted_access_token TEXT,
  encrypted_app_secret TEXT,
  encrypted_private_key TEXT,
  encrypted_private_key_passphrase TEXT,
  public_key_pem TEXT,
  public_key_uploaded_at TIMESTAMPTZ,
  last_ping_at TIMESTAMPTZ,
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_flow_meta_configs_tenant
  ON wa_flow_meta_configs (tenant_id, is_enabled);

ALTER TABLE wa_flow_meta_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_flow_meta_configs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON wa_flow_meta_configs;
CREATE POLICY tenant_isolation_policy ON wa_flow_meta_configs
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 4. SECURITY DEFINER resolver for public Meta Data Exchange webhook (no global RLS bypass)
CREATE OR REPLACE FUNCTION resolve_wa_flow_meta_endpoint(p_endpoint_token VARCHAR)
RETURNS TABLE(
  tenant_id UUID,
  config_id UUID,
  encrypted_app_secret TEXT,
  encrypted_private_key TEXT,
  encrypted_private_key_passphrase TEXT,
  is_enabled BOOLEAN
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    c.tenant_id,
    c.id AS config_id,
    c.encrypted_app_secret,
    c.encrypted_private_key,
    c.encrypted_private_key_passphrase,
    c.is_enabled
  FROM wa_flow_meta_configs c
  WHERE c.endpoint_token = p_endpoint_token
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION resolve_wa_flow_meta_endpoint(VARCHAR) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE wa_flow_meta_configs TO crm_app;
    GRANT EXECUTE ON FUNCTION resolve_wa_flow_meta_endpoint(VARCHAR) TO crm_app;
  END IF;
END
$$;
