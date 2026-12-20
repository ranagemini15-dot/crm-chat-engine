-- Migration 0026: Token versioning for Force Logout & SECURITY DEFINER helpers for Support Impersonation

-- 1. Tambah kolom token_version pada users (default 1 agar token lama terpetakan ke versi 1)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1;

-- 2. Force Logout per user (naikkan token_version agar seluruh JWT lama langsung tidak valid)
CREATE OR REPLACE FUNCTION super_admin_force_logout_user(
  p_user_id UUID
)
RETURNS TABLE(
  tenant_id UUID,
  new_token_version INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID;
  v_new_version INTEGER;
BEGIN
  SELECT u.tenant_id INTO v_tenant_id
  FROM users u
  WHERE u.id = p_user_id AND u.deleted_at IS NULL
  LIMIT 1;

  IF v_tenant_id IS NULL THEN
    RETURN;
  END IF;

  PERFORM set_config('app.current_tenant_id', v_tenant_id::text, true);

  UPDATE users u
  SET
    token_version = COALESCE(u.token_version, 1) + 1,
    updated_at = NOW()
  WHERE u.id = p_user_id AND u.deleted_at IS NULL
  RETURNING u.tenant_id, u.token_version INTO v_tenant_id, v_new_version;

  IF FOUND THEN
    RETURN QUERY SELECT v_tenant_id, v_new_version;
  END IF;
END;
$$;

-- 3. Force Logout seluruh user non-super_admin dalam 1 tenant
CREATE OR REPLACE FUNCTION super_admin_force_logout_tenant(
  p_tenant_id UUID
)
RETURNS TABLE(
  user_id UUID,
  new_token_version INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tenants WHERE id = p_tenant_id) THEN
    RETURN;
  END IF;

  PERFORM set_config('app.current_tenant_id', p_tenant_id::text, true);

  RETURN QUERY
  UPDATE users u
  SET
    token_version = COALESCE(u.token_version, 1) + 1,
    updated_at = NOW()
  WHERE u.tenant_id = p_tenant_id
    AND u.deleted_at IS NULL
    AND lower(u.role) <> 'super_admin'
  RETURNING u.id, u.token_version;
END;
$$;

-- 4. Cek status sesi user untuk JwtAuthGuard (fallback saat cache Redis miss)
CREATE OR REPLACE FUNCTION auth_get_user_session_state(
  p_user_id UUID
)
RETURNS TABLE(
  is_active BOOLEAN,
  is_deleted BOOLEAN,
  token_version INTEGER
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    u.is_active::boolean,
    (u.deleted_at IS NOT NULL)::boolean,
    COALESCE(u.token_version, 1)::int
  FROM users u
  WHERE u.id = p_user_id
  LIMIT 1;
$$;

-- 5. Ambil data target user + tenant untuk validasi Support Impersonation
CREATE OR REPLACE FUNCTION super_admin_get_impersonation_target(
  p_user_id UUID
)
RETURNS TABLE(
  id UUID,
  tenant_id UUID,
  tenant_name VARCHAR,
  tenant_short_id VARCHAR,
  tenant_is_active BOOLEAN,
  email VARCHAR,
  full_name VARCHAR,
  role VARCHAR,
  is_active BOOLEAN,
  is_deleted BOOLEAN,
  token_version INTEGER
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    u.id::uuid,
    u.tenant_id::uuid,
    t.name::varchar AS tenant_name,
    t.short_id::varchar AS tenant_short_id,
    t.is_active::boolean AS tenant_is_active,
    u.email::varchar,
    u.full_name::varchar,
    u.role::varchar,
    u.is_active::boolean,
    (u.deleted_at IS NOT NULL)::boolean AS is_deleted,
    COALESCE(u.token_version, 1)::int AS token_version
  FROM users u
  INNER JOIN tenants t ON t.id = u.tenant_id
  WHERE u.id = p_user_id
  LIMIT 1;
$$;

-- 6. Cabut EXECUTE dari PUBLIC dan berikan hanya ke crm_app
REVOKE ALL ON FUNCTION super_admin_force_logout_user(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION super_admin_force_logout_tenant(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_get_user_session_state(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION super_admin_get_impersonation_target(UUID) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT EXECUTE ON FUNCTION super_admin_force_logout_user(UUID) TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_force_logout_tenant(UUID) TO crm_app;
    GRANT EXECUTE ON FUNCTION auth_get_user_session_state(UUID) TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_get_impersonation_target(UUID) TO crm_app;
  END IF;
END
$$;