-- Migration 0040: Dynamic Favicon (Global App Default & Custom Tenant Favicon)

-- 1. Extend tenants table with favicon_url and use_logo_as_favicon
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS favicon_url TEXT,
  ADD COLUMN IF NOT EXISTS use_logo_as_favicon BOOLEAN NOT NULL DEFAULT FALSE;

-- Idempotent backfill of logo_url from legacy quotas JSONB
UPDATE tenants
SET logo_url = NULLIF(btrim(quotas->>'logoUrl'), '')
WHERE logo_url IS NULL
  AND quotas ? 'logoUrl'
  AND NULLIF(btrim(quotas->>'logoUrl'), '') IS NOT NULL;

-- 2. Singleton platform_settings table for global app branding
CREATE TABLE IF NOT EXISTS platform_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  app_name VARCHAR(150) NOT NULL DEFAULT 'CRMChatEngineBroadcast',
  app_logo_url TEXT,
  app_favicon_url TEXT,
  use_app_logo_as_favicon BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- 3. SECURITY DEFINER: read global platform branding
CREATE OR REPLACE FUNCTION get_platform_branding()
RETURNS TABLE(
  app_name VARCHAR,
  app_logo_url TEXT,
  app_favicon_url TEXT,
  use_app_logo_as_favicon BOOLEAN,
  updated_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    ps.app_name,
    ps.app_logo_url,
    ps.app_favicon_url,
    COALESCE(ps.use_app_logo_as_favicon, FALSE) AS use_app_logo_as_favicon,
    ps.updated_at
  FROM platform_settings ps
  WHERE ps.id = 1;
$$;

REVOKE ALL ON FUNCTION get_platform_branding() FROM PUBLIC;

-- 4. SECURITY DEFINER: update global platform branding (Super Admin)
CREATE OR REPLACE FUNCTION super_admin_update_platform_branding(
  p_set_app_name BOOLEAN,
  p_app_name VARCHAR,
  p_set_app_logo BOOLEAN,
  p_app_logo_url TEXT,
  p_set_app_favicon BOOLEAN,
  p_app_favicon_url TEXT,
  p_use_app_logo_as_favicon BOOLEAN
)
RETURNS TABLE(
  app_name VARCHAR,
  app_logo_url TEXT,
  app_favicon_url TEXT,
  use_app_logo_as_favicon BOOLEAN,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

  UPDATE platform_settings
  SET
    app_name = CASE
      WHEN COALESCE(p_set_app_name, FALSE) AND NULLIF(btrim(p_app_name), '') IS NOT NULL
        THEN btrim(p_app_name)
      ELSE platform_settings.app_name
    END,
    app_logo_url = CASE
      WHEN COALESCE(p_set_app_logo, FALSE)
        THEN NULLIF(btrim(p_app_logo_url), '')
      ELSE platform_settings.app_logo_url
    END,
    app_favicon_url = CASE
      WHEN COALESCE(p_set_app_favicon, FALSE)
        THEN NULLIF(btrim(p_app_favicon_url), '')
      ELSE platform_settings.app_favicon_url
    END,
    use_app_logo_as_favicon = COALESCE(p_use_app_logo_as_favicon, platform_settings.use_app_logo_as_favicon),
    updated_at = NOW()
  WHERE id = 1;

  RETURN QUERY
  SELECT
    ps.app_name,
    ps.app_logo_url,
    ps.app_favicon_url,
    COALESCE(ps.use_app_logo_as_favicon, FALSE) AS use_app_logo_as_favicon,
    ps.updated_at
  FROM platform_settings ps
  WHERE ps.id = 1;
END;
$$;

REVOKE ALL ON FUNCTION super_admin_update_platform_branding(BOOLEAN, VARCHAR, BOOLEAN, TEXT, BOOLEAN, TEXT, BOOLEAN) FROM PUBLIC;

-- 5. SECURITY DEFINER: public branding resolver (no auth required for /login and live favicon)
CREATE OR REPLACE FUNCTION resolve_public_branding(
  p_tenant_id UUID DEFAULT NULL,
  p_tenant_short_id VARCHAR DEFAULT NULL
)
RETURNS TABLE(
  app_name VARCHAR,
  app_logo_url TEXT,
  app_favicon_url TEXT,
  use_app_logo_as_favicon BOOLEAN,
  tenant_name VARCHAR,
  tenant_logo_url TEXT,
  tenant_favicon_url TEXT,
  tenant_use_logo_as_favicon BOOLEAN,
  platform_updated_at TIMESTAMPTZ,
  tenant_updated_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    ps.app_name,
    ps.app_logo_url,
    ps.app_favicon_url,
    COALESCE(ps.use_app_logo_as_favicon, FALSE) AS use_app_logo_as_favicon,
    t.name AS tenant_name,
    COALESCE(NULLIF(btrim(t.logo_url), ''), NULLIF(btrim(t.quotas->>'logoUrl'), '')) AS tenant_logo_url,
    NULLIF(btrim(t.favicon_url), '') AS tenant_favicon_url,
    COALESCE(t.use_logo_as_favicon, FALSE) AS tenant_use_logo_as_favicon,
    ps.updated_at AS platform_updated_at,
    t.updated_at AS tenant_updated_at
  FROM platform_settings ps
  LEFT JOIN tenants t
    ON t.is_active = TRUE
   AND (
     (p_tenant_id IS NOT NULL AND t.id = p_tenant_id)
     OR (
       p_tenant_id IS NULL
       AND p_tenant_short_id IS NOT NULL
       AND btrim(p_tenant_short_id) <> ''
       AND lower(t.short_id) = lower(btrim(p_tenant_short_id))
     )
   )
  WHERE ps.id = 1
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION resolve_public_branding(UUID, VARCHAR) FROM PUBLIC;

-- 6. Update super_admin_list_tenants() backward-compatibly with favicon_url & use_logo_as_favicon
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
  logo_url TEXT,
  favicon_url TEXT,
  use_logo_as_favicon BOOLEAN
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
    COALESCE(t.logo_url, t.quotas->>'logoUrl') AS logo_url,
    t.favicon_url,
    COALESCE(t.use_logo_as_favicon, FALSE) AS use_logo_as_favicon
  FROM tenants t
  ORDER BY t.created_at DESC;
$$;

REVOKE ALL ON FUNCTION super_admin_list_tenants() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT EXECUTE ON FUNCTION get_platform_branding() TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_update_platform_branding(BOOLEAN, VARCHAR, BOOLEAN, TEXT, BOOLEAN, TEXT, BOOLEAN) TO crm_app;
    GRANT EXECUTE ON FUNCTION resolve_public_branding(UUID, VARCHAR) TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_list_tenants() TO crm_app;
  END IF;
END
$$;
