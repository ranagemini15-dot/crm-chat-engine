-- Migration 0004: Security-definer helper to resolve tenant_id & channel_id from X-Number-Key
CREATE OR REPLACE FUNCTION resolve_channel_by_number_key(p_number_key VARCHAR)
RETURNS TABLE(tenant_id UUID, channel_id UUID)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT wc.tenant_id, wc.id AS channel_id
  FROM wa_channels wc
  WHERE wc.number_key = p_number_key
  LIMIT 1;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT EXECUTE ON FUNCTION resolve_channel_by_number_key(VARCHAR) TO crm_app;
  END IF;
END
$$;
