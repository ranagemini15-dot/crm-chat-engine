-- Migration 0016: Enterprise RBAC Audit Logs & Self-Service Multi-Tenant Onboarding

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_email VARCHAR(255),
  action VARCHAR(100) NOT NULL,
  target_type VARCHAR(60),
  target_id VARCHAR(100),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant ON audit_logs (tenant_id, created_at DESC);

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON audit_logs;
CREATE POLICY tenant_isolation_policy ON audit_logs
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE OR REPLACE FUNCTION register_tenant_workspace(
  p_company_name VARCHAR,
  p_short_id VARCHAR,
  p_api_key VARCHAR,
  p_full_name VARCHAR,
  p_email VARCHAR,
  p_password_hash TEXT
)
RETURNS TABLE(
  tenant_id UUID,
  user_id UUID,
  email VARCHAR,
  full_name VARCHAR,
  role VARCHAR
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID;
  v_user_id UUID;
BEGIN
  IF EXISTS (SELECT 1 FROM users WHERE users.email = lower(p_email)) THEN
    RAISE EXCEPTION 'EMAIL_EXISTS';
  END IF;

  INSERT INTO tenants (name, short_id, api_key, quotas)
  VALUES (
    p_company_name,
    p_short_id,
    p_api_key,
    '{"maxChannels": 3, "dailyBroadcastLimit": 1000, "monthlyAiTokens": 500000, "monthlyExternalApiCalls": 5000}'::jsonb
  )
  RETURNING id INTO v_tenant_id;

  INSERT INTO users (tenant_id, full_name, email, password_hash, role, is_active)
  VALUES (v_tenant_id, p_full_name, lower(p_email), p_password_hash, 'owner', TRUE)
  RETURNING id INTO v_user_id;

  INSERT INTO bot_configs (tenant_id, bot_role, display_name, system_prompt, llm_model, is_active)
  VALUES
    (v_tenant_id, 'sales', 'Asisten Sales', 'Anda adalah asisten sales yang ramah, sopan, dan membantu pelanggan memahami produk serta mengarahkan ke transaksi.', 'gemini-2.5-flash', TRUE),
    (v_tenant_id, 'cs', 'Asisten Customer Service', 'Anda adalah Customer Service yang empatik, sabar, dan siap membantu kendala pelanggan dengan solusi jelas.', 'gemini-2.5-flash', TRUE),
    (v_tenant_id, 'marketing', 'Asisten Marketing', 'Anda adalah asisten marketing yang informatif menyampaikan promo dan penawaran terbaru.', 'gemini-2.5-flash', TRUE);

  INSERT INTO audit_logs (tenant_id, actor_user_id, actor_email, action, target_type, target_id, metadata)
  VALUES (v_tenant_id, v_user_id, lower(p_email), 'tenant.registered', 'tenant', v_tenant_id::text, jsonb_build_object('companyName', p_company_name));

  RETURN QUERY SELECT v_tenant_id, v_user_id, lower(p_email)::varchar, p_full_name::varchar, 'owner'::varchar;
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE audit_logs TO crm_app;
    GRANT EXECUTE ON FUNCTION register_tenant_workspace(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, TEXT) TO crm_app;
  END IF;
END
$$;
