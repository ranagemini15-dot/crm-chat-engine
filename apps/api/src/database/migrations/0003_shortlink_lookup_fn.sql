-- Migration 0003: Security-definer helper for public shortlink tenant resolution
CREATE OR REPLACE FUNCTION resolve_broadcast_log_tenant(p_log_id UUID)
RETURNS TABLE(tenant_id UUID, campaign_id UUID)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT bl.tenant_id, bl.campaign_id
  FROM broadcast_logs bl
  WHERE bl.id = p_log_id
  LIMIT 1;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT EXECUTE ON FUNCTION resolve_broadcast_log_tenant(UUID) TO crm_app;
  END IF;
END
$$;
