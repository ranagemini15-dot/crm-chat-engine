-- Migration 0021: SECURITY DEFINER helpers for Super Admin tenant metadata, feature flags & user lifecycle

-- 1. Update nama, logo_url, dan plan_code terpisah dari quotas JSONB
CREATE OR REPLACE FUNCTION super_admin_update_tenant_meta(
  p_tenant_id UUID,
  p_name VARCHAR DEFAULT NULL,
  p_logo_url TEXT DEFAULT NULL,
  p_plan_code VARCHAR DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE tenants
  SET
    name = COALESCE(p_name, name),
    logo_url = CASE WHEN p_logo_url IS NOT NULL THEN NULLIF(btrim(p_logo_url), '') ELSE logo_url END,
    plan_code = CASE WHEN p_plan_code IS NOT NULL THEN NULLIF(btrim(p_plan_code), '') ELSE plan_code END,
    updated_at = NOW()
  WHERE id = p_tenant_id;

  RETURN FOUND;
END;
$$;

-- 2. Merge feature_flags JSONB per tenant
CREATE OR REPLACE FUNCTION super_admin_update_tenant_flags(
  p_tenant_id UUID,
  p_flags JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_flags JSONB;
BEGIN
  UPDATE tenants
  SET
    feature_flags = COALESCE(feature_flags, '{}'::jsonb) || COALESCE(p_flags, '{}'::jsonb),
    updated_at = NOW()
  WHERE id = p_tenant_id
  RETURNING feature_flags INTO v_flags;

  RETURN v_flags;
END;
$$;

-- 3. Update profil user lintas tenant (cek duplikat email + set RLS tenant context)
CREATE OR REPLACE FUNCTION super_admin_update_user_profile(
  p_user_id UUID,
  p_full_name VARCHAR DEFAULT NULL,
  p_email VARCHAR DEFAULT NULL,
  p_tenant_id UUID DEFAULT NULL,
  p_update_whatsapp BOOLEAN DEFAULT FALSE,
  p_whatsapp_phone VARCHAR DEFAULT NULL,
  p_briefing_role VARCHAR DEFAULT NULL,
  p_update_erp_sales BOOLEAN DEFAULT FALSE,
  p_erp_sales_person_code VARCHAR DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current_tenant UUID;
  v_normalized_email VARCHAR;
BEGIN
  SELECT tenant_id INTO v_current_tenant FROM users WHERE id = p_user_id AND deleted_at IS NULL LIMIT 1;
  IF v_current_tenant IS NULL THEN
    RETURN FALSE;
  END IF;

  IF p_email IS NOT NULL THEN
    v_normalized_email := lower(btrim(p_email));
    IF EXISTS (
      SELECT 1 FROM users
      WHERE lower(email) = v_normalized_email
        AND id <> p_user_id
        AND deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'EMAIL_EXISTS';
    END IF;
  END IF;

  PERFORM set_config('app.current_tenant_id', COALESCE(p_tenant_id, v_current_tenant)::text, true);

  UPDATE users
  SET
    full_name = COALESCE(p_full_name, full_name),
    email = COALESCE(v_normalized_email, email),
    tenant_id = COALESCE(p_tenant_id, tenant_id),
    whatsapp_phone = CASE WHEN p_update_whatsapp THEN NULLIF(btrim(p_whatsapp_phone), '') ELSE whatsapp_phone END,
    briefing_role = COALESCE(p_briefing_role, briefing_role),
    erp_sales_person_code = CASE WHEN p_update_erp_sales THEN NULLIF(btrim(p_erp_sales_person_code), '') ELSE erp_sales_person_code END,
    updated_at = NOW()
  WHERE id = p_user_id AND deleted_at IS NULL;

  RETURN FOUND;
END;
$$;

-- 4. Soft-delete user lintas tenant
CREATE OR REPLACE FUNCTION super_admin_soft_delete_user(
  p_user_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID;
BEGIN
  SELECT tenant_id INTO v_tenant_id FROM users WHERE id = p_user_id AND deleted_at IS NULL LIMIT 1;
  IF v_tenant_id IS NULL THEN
    RETURN NULL;
  END IF;

  PERFORM set_config('app.current_tenant_id', v_tenant_id::text, true);

  UPDATE users
  SET
    deleted_at = NOW(),
    is_active = FALSE,
    updated_at = NOW()
  WHERE id = p_user_id AND deleted_at IS NULL;

  RETURN v_tenant_id;
END;
$$;

-- 5. Hitung tenant yang memakai paket sebelum DELETE /plans/:id
CREATE OR REPLACE FUNCTION super_admin_count_tenants_by_plan(
  p_plan_id UUID
)
RETURNS INTEGER
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT count(*)::int
  FROM tenants t
  INNER JOIN platform_plans p ON p.code = t.plan_code
  WHERE p.id = p_plan_id;
$$;

-- 6. Cabut EXECUTE dari PUBLIC dan berikan hanya ke crm_app
REVOKE ALL ON FUNCTION super_admin_update_tenant_meta(UUID, VARCHAR, TEXT, VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION super_admin_update_tenant_flags(UUID, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION super_admin_update_user_profile(UUID, VARCHAR, VARCHAR, UUID, BOOLEAN, VARCHAR, VARCHAR, BOOLEAN, VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION super_admin_soft_delete_user(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION super_admin_count_tenants_by_plan(UUID) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT EXECUTE ON FUNCTION super_admin_update_tenant_meta(UUID, VARCHAR, TEXT, VARCHAR) TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_update_tenant_flags(UUID, JSONB) TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_update_user_profile(UUID, VARCHAR, VARCHAR, UUID, BOOLEAN, VARCHAR, VARCHAR, BOOLEAN, VARCHAR) TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_soft_delete_user(UUID) TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_count_tenants_by_plan(UUID) TO crm_app;
  END IF;
END
$$;