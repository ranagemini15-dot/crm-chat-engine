-- Migration 0017: Fix register_tenant_workspace columns (slug, api_key_prefix, api_key_hash) & RLS context

DROP FUNCTION IF EXISTS register_tenant_workspace(VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, TEXT);

CREATE OR REPLACE FUNCTION register_tenant_workspace(
  p_company_name VARCHAR,
  p_short_id VARCHAR,
  p_slug VARCHAR,
  p_api_key_prefix VARCHAR,
  p_api_key_hash TEXT,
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

  INSERT INTO tenants (short_id, name, slug, api_key_prefix, api_key_hash, quotas, timezone)
  VALUES (
    p_short_id,
    p_company_name,
    p_slug,
    p_api_key_prefix,
    p_api_key_hash,
    '{"maxChannels": 3, "dailyBroadcastLimit": 1000, "monthlyAiTokens": 500000, "monthlyExternalApiCalls": 5000}'::jsonb,
    'Asia/Jakarta'
  )
  RETURNING id INTO v_tenant_id;

  PERFORM set_config('app.current_tenant_id', v_tenant_id::text, true);

  INSERT INTO users (tenant_id, full_name, email, password_hash, role, is_active)
  VALUES (v_tenant_id, p_full_name, lower(p_email), p_password_hash, 'owner', TRUE)
  RETURNING id INTO v_user_id;

  INSERT INTO bot_configs (tenant_id, bot_role, display_name, system_prompt, model_name, is_active)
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
    GRANT EXECUTE ON FUNCTION register_tenant_workspace(VARCHAR, VARCHAR, VARCHAR, VARCHAR, TEXT, VARCHAR, VARCHAR, TEXT) TO crm_app;
  END IF;
END
$$;
