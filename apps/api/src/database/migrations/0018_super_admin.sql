-- Migration 0018: Platform Super Admin role & cross-tenant management functions

UPDATE users
SET role = 'super_admin', updated_at = NOW()
WHERE email = 'admin@internal.local' AND role = 'owner';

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
  contacts_count INTEGER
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
    (SELECT count(*)::int FROM contacts c WHERE c.tenant_id = t.id) AS contacts_count
  FROM tenants t
  ORDER BY t.created_at DESC;
$$;

CREATE OR REPLACE FUNCTION super_admin_list_all_channels()
RETURNS TABLE(
  id UUID,
  tenant_id UUID,
  tenant_name VARCHAR,
  tenant_short_id VARCHAR,
  name VARCHAR,
  phone_number VARCHAR,
  engine_type VARCHAR,
  status VARCHAR,
  instance_name VARCHAR,
  number_key VARCHAR,
  created_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    wc.id,
    wc.tenant_id,
    t.name AS tenant_name,
    t.short_id AS tenant_short_id,
    wc.name,
    wc.phone_number,
    wc.engine_type,
    wc.status,
    wc.instance_name,
    wc.number_key,
    wc.created_at
  FROM wa_channels wc
  INNER JOIN tenants t ON t.id = wc.tenant_id
  ORDER BY wc.created_at DESC;
$$;

CREATE OR REPLACE FUNCTION super_admin_update_tenant(
  p_tenant_id UUID,
  p_is_active BOOLEAN,
  p_quotas JSONB
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE tenants
  SET
    is_active = COALESCE(p_is_active, is_active),
    quotas = COALESCE(p_quotas, quotas),
    updated_at = NOW()
  WHERE id = p_tenant_id;

  RETURN FOUND;
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT EXECUTE ON FUNCTION super_admin_list_tenants() TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_list_all_channels() TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_update_tenant(UUID, BOOLEAN, JSONB) TO crm_app;
  END IF;
END
$$;
