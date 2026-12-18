-- Migration 0019: Platform Master Plans & Super Admin Cross-Tenant User Management

CREATE TABLE IF NOT EXISTS platform_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  price_monthly INTEGER NOT NULL DEFAULT 0,
  quotas JSONB NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO platform_plans (code, name, description, price_monthly, quotas)
VALUES
  ('starter', 'Starter', 'Cocok untuk toko & UMKM baru mulai', 0, '{"maxChannels": 3, "dailyBroadcastLimit": 1000, "monthlyAiTokens": 500000, "monthlyExternalApiCalls": 5000}'::jsonb),
  ('business', 'Business', 'Untuk tim Sales & CS bertumbuh dengan banyak nomor', 499000, '{"maxChannels": 10, "dailyBroadcastLimit": 15000, "monthlyAiTokens": 3000000, "monthlyExternalApiCalls": 50000}'::jsonb),
  ('enterprise', 'Enterprise', 'Kapasitas tinggi untuk korporasi & multi-cabang', 1999000, '{"maxChannels": 50, "dailyBroadcastLimit": 500000, "monthlyAiTokens": 25000000, "monthlyExternalApiCalls": 500000}'::jsonb)
ON CONFLICT (code) DO NOTHING;

CREATE OR REPLACE FUNCTION super_admin_list_all_users()
RETURNS TABLE(
  id UUID,
  tenant_id UUID,
  tenant_name VARCHAR,
  tenant_short_id VARCHAR,
  full_name VARCHAR,
  email VARCHAR,
  role VARCHAR,
  is_active BOOLEAN,
  created_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    u.id,
    u.tenant_id,
    t.name AS tenant_name,
    t.short_id AS tenant_short_id,
    u.full_name,
    u.email,
    u.role,
    u.is_active,
    u.created_at
  FROM users u
  INNER JOIN tenants t ON t.id = u.tenant_id
  ORDER BY u.created_at DESC;
$$;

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
  IF EXISTS (SELECT 1 FROM users WHERE users.email = lower(p_email)) THEN
    RAISE EXCEPTION 'EMAIL_EXISTS';
  END IF;

  PERFORM set_config('app.current_tenant_id', p_tenant_id::text, true);

  INSERT INTO users (tenant_id, full_name, email, password_hash, role, is_active)
  VALUES (p_tenant_id, p_full_name, lower(p_email), p_password_hash, p_role, TRUE)
  RETURNING id INTO v_user_id;

  RETURN v_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION super_admin_update_user(
  p_user_id UUID,
  p_role VARCHAR,
  p_is_active BOOLEAN,
  p_password_hash TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID;
BEGIN
  SELECT tenant_id INTO v_tenant_id FROM users WHERE id = p_user_id LIMIT 1;
  IF v_tenant_id IS NULL THEN
    RETURN FALSE;
  END IF;

  PERFORM set_config('app.current_tenant_id', v_tenant_id::text, true);

  UPDATE users
  SET
    role = COALESCE(p_role, role),
    is_active = COALESCE(p_is_active, is_active),
    password_hash = COALESCE(p_password_hash, password_hash),
    updated_at = NOW()
  WHERE id = p_user_id;

  RETURN FOUND;
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE platform_plans TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_list_all_users() TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_create_user(UUID, VARCHAR, VARCHAR, TEXT, VARCHAR) TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_update_user(UUID, VARCHAR, BOOLEAN, TEXT) TO crm_app;
  END IF;
END
$$;
