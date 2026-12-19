-- Migration 0020: Super Admin Hardening, Audit Logs & Tenant Feature Flags

-- 1. Tambah plan_code, feature_flags, dan logo_url terpisah dari quotas JSONB
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS plan_code VARCHAR(40),
  ADD COLUMN IF NOT EXISTS feature_flags JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS logo_url TEXT;

-- 2. Immutable Audit Log khusus aksi Platform Super Admin
CREATE TABLE IF NOT EXISTS super_admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_email VARCHAR(255),
  action VARCHAR(80) NOT NULL,          -- mis: tenant.create, tenant.update, user.delete, plan.update
  target_type VARCHAR(40) NOT NULL,     -- tenant, user, plan, channel, erp, flag
  target_id VARCHAR(120),
  target_tenant_id UUID REFERENCES tenants(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sa_audit_created_at ON super_admin_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sa_audit_action ON super_admin_audit_logs (action, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sa_audit_target_tenant ON super_admin_audit_logs (target_tenant_id, created_at DESC);

-- 3. Perketat fungsi super_admin_list_all_channels agar TIDAK mengembalikan raw number_key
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
    CASE
      WHEN wc.number_key IS NULL OR length(wc.number_key) <= 10 THEN '••••••••'
      ELSE left(wc.number_key, 6) || '••••' || right(wc.number_key, 4)
    END::varchar AS number_key,
    wc.created_at
  FROM wa_channels wc
  INNER JOIN tenants t ON t.id = wc.tenant_id
  ORDER BY wc.created_at DESC;
$$;

-- 4. Perbaiki cek duplikat email pada super_admin_create_user (abaikan soft-deleted users)
CREATE OR REPLACE FUNCTION super_admin_create_user(
  p_tenant_id UUID,
  p_full_name VARCHAR,
  p_email VARCHAR,
  p_password_hash TEXT,
  p_role VARCHAR
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
BEGIN
  IF EXISTS (
    SELECT 1 FROM users
    WHERE lower(users.email) = lower(p_email)
      AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'EMAIL_EXISTS';
  END IF;

  PERFORM set_config('app.current_tenant_id', p_tenant_id::text, true);

  INSERT INTO users (tenant_id, full_name, email, password_hash, role, is_active)
  VALUES (p_tenant_id, p_full_name, lower(p_email), p_password_hash, p_role, TRUE)
  RETURNING id INTO v_user_id;

  RETURN v_user_id;
END;
$$;

-- 5. Helper tulis & baca audit log (append-only untuk crm_app)
CREATE OR REPLACE FUNCTION super_admin_write_audit(
  p_actor_user_id UUID,
  p_actor_email VARCHAR,
  p_action VARCHAR,
  p_target_type VARCHAR,
  p_target_id VARCHAR,
  p_target_tenant_id UUID,
  p_metadata JSONB DEFAULT '{}'::jsonb,
  p_ip_address VARCHAR DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  INSERT INTO super_admin_audit_logs (
    actor_user_id, actor_email, action, target_type,
    target_id, target_tenant_id, metadata, ip_address
  )
  VALUES (
    p_actor_user_id, p_actor_email, p_action, p_target_type,
    p_target_id, p_target_tenant_id, COALESCE(p_metadata, '{}'::jsonb), p_ip_address
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION super_admin_list_audit_logs(p_limit INTEGER DEFAULT 100)
RETURNS TABLE(
  id UUID,
  actor_email VARCHAR,
  action VARCHAR,
  target_type VARCHAR,
  target_id VARCHAR,
  target_tenant_id UUID,
  metadata JSONB,
  ip_address VARCHAR,
  created_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    l.id, l.actor_email, l.action, l.target_type,
    l.target_id, l.target_tenant_id, l.metadata, l.ip_address, l.created_at
  FROM super_admin_audit_logs l
  ORDER BY l.created_at DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
$$;

-- 6. Cabut izin EXECUTE default dari PUBLIC pada seluruh fungsi SECURITY DEFINER super_admin_*
REVOKE ALL ON FUNCTION super_admin_list_tenants() FROM PUBLIC;
REVOKE ALL ON FUNCTION super_admin_list_all_channels() FROM PUBLIC;
REVOKE ALL ON FUNCTION super_admin_update_tenant(UUID, BOOLEAN, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION super_admin_list_all_users() FROM PUBLIC;
REVOKE ALL ON FUNCTION super_admin_create_user(UUID, VARCHAR, VARCHAR, TEXT, VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION super_admin_update_user(UUID, VARCHAR, BOOLEAN, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION super_admin_write_audit(UUID, VARCHAR, VARCHAR, VARCHAR, VARCHAR, UUID, JSONB, VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION super_admin_list_audit_logs(INTEGER) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT ON TABLE super_admin_audit_logs TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_list_tenants() TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_list_all_channels() TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_update_tenant(UUID, BOOLEAN, JSONB) TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_list_all_users() TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_create_user(UUID, VARCHAR, VARCHAR, TEXT, VARCHAR) TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_update_user(UUID, VARCHAR, BOOLEAN, TEXT) TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_write_audit(UUID, VARCHAR, VARCHAR, VARCHAR, VARCHAR, UUID, JSONB, VARCHAR) TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_list_audit_logs(INTEGER) TO crm_app;
  END IF;
END
$$;