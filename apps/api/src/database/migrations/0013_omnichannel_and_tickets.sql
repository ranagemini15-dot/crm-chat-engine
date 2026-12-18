-- Migration 0013: Omnichannel Connectors (Web Chat, Telegram, Meta CAPI, Marketplace) & Ticket Fields

CREATE TABLE IF NOT EXISTS omnichannel_connectors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  channel_type VARCHAR(40) NOT NULL,
  name VARCHAR(150) NOT NULL,
  channel_id UUID REFERENCES wa_channels(id) ON DELETE SET NULL,
  public_key VARCHAR(100) UNIQUE,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_omnichannel_tenant ON omnichannel_connectors (tenant_id, channel_type, is_active);

ALTER TABLE omnichannel_connectors ENABLE ROW LEVEL SECURITY;
ALTER TABLE omnichannel_connectors FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON omnichannel_connectors;
CREATE POLICY tenant_isolation_policy ON omnichannel_connectors
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS ticket_subject VARCHAR(200),
  ADD COLUMN IF NOT EXISTS ticket_priority VARCHAR(24) NOT NULL DEFAULT 'normal';

CREATE OR REPLACE FUNCTION resolve_widget_by_key(p_public_key VARCHAR)
RETURNS TABLE(
  tenant_id UUID,
  connector_id UUID,
  channel_id UUID,
  name VARCHAR,
  config JSONB,
  is_active BOOLEAN
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    o.tenant_id,
    o.id AS connector_id,
    o.channel_id,
    o.name,
    o.config,
    o.is_active
  FROM omnichannel_connectors o
  WHERE o.public_key = p_public_key
    AND o.channel_type = 'web_chat'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION resolve_telegram_connector(p_connector_id UUID)
RETURNS TABLE(
  tenant_id UUID,
  channel_id UUID,
  config JSONB,
  is_active BOOLEAN
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    o.tenant_id,
    o.channel_id,
    o.config,
    o.is_active
  FROM omnichannel_connectors o
  WHERE o.id = p_connector_id
    AND o.channel_type = 'telegram'
  LIMIT 1;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE omnichannel_connectors TO crm_app;
    GRANT EXECUTE ON FUNCTION resolve_widget_by_key(VARCHAR) TO crm_app;
    GRANT EXECUTE ON FUNCTION resolve_telegram_connector(UUID) TO crm_app;
  END IF;
END
$$;
