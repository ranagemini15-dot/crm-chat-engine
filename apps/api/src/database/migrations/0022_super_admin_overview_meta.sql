-- Migration 0022: Expose plan_code, feature_flags, and logo_url in super_admin_list_tenants()

DROP FUNCTION IF EXISTS super_admin_list_tenants();

CREATE OR REPLACE FUNCTION super_admin_list_tenants()
RETURNS TABLE(
  id UUID,
  short_id VARCHAR,
  name VARCHAR,
  slug VARCHAR,
  timezone VARCHAR,
  quotas JSONB,
  is_active BOOLEAN,
  created_at TIMESTAMPTZ,
  users_count INTEGER,
  channels_count INTEGER,
  connected_channels_count INTEGER,
  contacts_count INTEGER,
  plan_code VARCHAR,
  feature_flags JSONB,
  logo_url TEXT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    t.id,
    t.short_id,
    t.name,
    t.slug,
    t.timezone,
    t.quotas,
    t.is_active,
    t.created_at,
    (SELECT count(*)::int FROM users u WHERE u.tenant_id = t.id) AS users_count,
    (SELECT count(*)::int FROM wa_channels wc WHERE wc.tenant_id = t.id) AS channels_count,
    (SELECT count(*)::int FROM wa_channels wc WHERE wc.tenant_id = t.id AND wc.status = 'open') AS connected_channels_count,
    (SELECT count(*)::int FROM contacts c WHERE c.tenant_id = t.id) AS contacts_count,
    t.plan_code,
    COALESCE(t.feature_flags, '{}'::jsonb) AS feature_flags,
    COALESCE(t.logo_url, t.quotas->>'logoUrl') AS logo_url
  FROM tenants t
  ORDER BY t.created_at DESC;
$$;

REVOKE ALL ON FUNCTION super_admin_list_tenants() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT EXECUTE ON FUNCTION super_admin_list_tenants() TO crm_app;
  END IF;
END
$$;