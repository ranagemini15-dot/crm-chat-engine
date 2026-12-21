-- Migration 0039: Omnichannel Hardening (soft-delete filtering on security-definer resolvers & active partial index)

CREATE INDEX IF NOT EXISTS idx_omnichannel_active_tenant
  ON omnichannel_connectors (tenant_id, channel_type)
  WHERE deleted_at IS NULL;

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
    AND o.deleted_at IS NULL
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
    AND o.deleted_at IS NULL
  LIMIT 1;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT EXECUTE ON FUNCTION resolve_widget_by_key(VARCHAR) TO crm_app;
    GRANT EXECUTE ON FUNCTION resolve_telegram_connector(UUID) TO crm_app;
  END IF;
END
$$;
