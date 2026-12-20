-- Migration 0024: SECURITY DEFINER read-only views & AI advisor kill-switch for Super Admin ERP & AI Hub

-- 1. Daftar integrasi ERP lintas tenant (tanpa mengembalikan encrypted_api_key)
CREATE OR REPLACE FUNCTION super_admin_list_erp_integrations()
RETURNS TABLE(
  id UUID,
  tenant_id UUID,
  tenant_name VARCHAR,
  tenant_short_id VARCHAR,
  provider VARCHAR,
  base_url TEXT,
  tenant_code VARCHAR,
  has_api_key BOOLEAN,
  is_active BOOLEAN,
  last_sync_at TIMESTAMPTZ,
  last_health_status VARCHAR,
  updated_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    e.id::uuid,
    e.tenant_id::uuid,
    t.name::varchar AS tenant_name,
    t.short_id::varchar AS tenant_short_id,
    e.provider::varchar,
    e.base_url::text,
    e.tenant_code::varchar,
    (e.encrypted_api_key IS NOT NULL AND btrim(e.encrypted_api_key) <> '')::boolean AS has_api_key,
    e.is_active::boolean,
    e.last_sync_at::timestamptz,
    e.last_health_status::varchar,
    e.updated_at::timestamptz
  FROM tenant_erp_integrations e
  INNER JOIN tenants t ON t.id = e.tenant_id
  ORDER BY e.is_active DESC, e.updated_at DESC;
$$;

-- 2. Agregasi external_api_logs per tenant (tanpa payload/PII)
CREATE OR REPLACE FUNCTION super_admin_list_external_api_stats()
RETURNS TABLE(
  tenant_id UUID,
  tenant_name VARCHAR,
  tenant_short_id VARCHAR,
  total_24h INTEGER,
  failed_24h INTEGER,
  total_7d INTEGER,
  failed_7d INTEGER,
  last_request_at TIMESTAMPTZ,
  last_error_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    l.tenant_id::uuid,
    t.name::varchar AS tenant_name,
    t.short_id::varchar AS tenant_short_id,
    count(*) FILTER (WHERE l.created_at >= NOW() - INTERVAL '24 hours')::int AS total_24h,
    count(*) FILTER (
      WHERE l.created_at >= NOW() - INTERVAL '24 hours'
        AND (
          lower(COALESCE(l.status, '')) IN ('failed', 'error', 'timeout', 'rejected', 'dead')
          OR COALESCE(l.status, '') LIKE '4%'
          OR COALESCE(l.status, '') LIKE '5%'
        )
    )::int AS failed_24h,
    count(*) FILTER (WHERE l.created_at >= NOW() - INTERVAL '7 days')::int AS total_7d,
    count(*) FILTER (
      WHERE l.created_at >= NOW() - INTERVAL '7 days'
        AND (
          lower(COALESCE(l.status, '')) IN ('failed', 'error', 'timeout', 'rejected', 'dead')
          OR COALESCE(l.status, '') LIKE '4%'
          OR COALESCE(l.status, '') LIKE '5%'
        )
    )::int AS failed_7d,
    max(l.created_at)::timestamptz AS last_request_at,
    max(l.created_at) FILTER (
      WHERE lower(COALESCE(l.status, '')) IN ('failed', 'error', 'timeout', 'rejected', 'dead')
         OR COALESCE(l.status, '') LIKE '4%'
         OR COALESCE(l.status, '') LIKE '5%'
    )::timestamptz AS last_error_at
  FROM external_api_logs l
  INNER JOIN tenants t ON t.id = l.tenant_id
  WHERE l.created_at >= NOW() - INTERVAL '7 days'
  GROUP BY l.tenant_id, t.name, t.short_id
  ORDER BY failed_24h DESC, total_24h DESC, t.name ASC;
$$;

-- 3. Daftar error terbaru external_api_logs (tanpa request_payload / response_payload)
CREATE OR REPLACE FUNCTION super_admin_list_external_api_errors(
  p_limit INTEGER DEFAULT 25
)
RETURNS TABLE(
  id UUID,
  tenant_id UUID,
  tenant_name VARCHAR,
  tenant_short_id VARCHAR,
  endpoint VARCHAR,
  status VARCHAR,
  error_message TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    l.id::uuid,
    l.tenant_id::uuid,
    t.name::varchar AS tenant_name,
    t.short_id::varchar AS tenant_short_id,
    l.endpoint::varchar,
    l.status::varchar,
    left(COALESCE(l.error_message, ''), 300)::text AS error_message,
    l.created_at::timestamptz
  FROM external_api_logs l
  INNER JOIN tenants t ON t.id = l.tenant_id
  WHERE lower(COALESCE(l.status, '')) IN ('failed', 'error', 'timeout', 'rejected', 'dead')
     OR COALESCE(l.status, '') LIKE '4%'
     OR COALESCE(l.status, '') LIKE '5%'
     OR (l.error_message IS NOT NULL AND btrim(l.error_message) <> '')
  ORDER BY l.created_at DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 25), 1), 100);
$$;

-- 4. Agregasi AI Governance per tenant (profil advisor, bot aktif, BYOK bot, aktivitas 7 hari)
CREATE OR REPLACE FUNCTION super_admin_list_ai_governance()
RETURNS TABLE(
  tenant_id UUID,
  has_profile BOOLEAN,
  advisor_enabled BOOLEAN,
  monthly_advisor_token_cap INTEGER,
  bot_directive_mode VARCHAR,
  last_analyzed_at TIMESTAMPTZ,
  morning_briefing_time VARCHAR,
  nightly_analysis_time VARCHAR,
  active_bots_count INTEGER,
  bot_models TEXT[],
  has_bot_byok BOOLEAN,
  recs_7d INTEGER,
  recs_pending INTEGER,
  briefings_sent_7d INTEGER,
  briefings_failed_7d INTEGER,
  directives_pending INTEGER,
  partner_offers_7d INTEGER
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    t.id::uuid AS tenant_id,
    (p.id IS NOT NULL)::boolean AS has_profile,
    COALESCE(p.advisor_enabled, FALSE)::boolean AS advisor_enabled,
    p.monthly_advisor_token_cap::int,
    p.bot_directive_mode::varchar,
    p.last_analyzed_at::timestamptz,
    p.morning_briefing_time::varchar,
    p.nightly_analysis_time::varchar,
    (
      SELECT count(*)::int
      FROM bot_configs bc
      WHERE bc.tenant_id = t.id AND bc.deleted_at IS NULL AND bc.is_active = TRUE
    ) AS active_bots_count,
    (
      SELECT COALESCE(
        array_agg(DISTINCT bc.model_name::text) FILTER (
          WHERE bc.model_name IS NOT NULL AND btrim(bc.model_name) <> ''
        ),
        ARRAY[]::text[]
      )
      FROM bot_configs bc
      WHERE bc.tenant_id = t.id AND bc.deleted_at IS NULL AND bc.is_active = TRUE
    ) AS bot_models,
    EXISTS (
      SELECT 1
      FROM bot_configs bc
      WHERE bc.tenant_id = t.id
        AND bc.deleted_at IS NULL
        AND bc.is_active = TRUE
        AND bc.encrypted_api_keys IS NOT NULL
        AND btrim(bc.encrypted_api_keys) <> ''
    )::boolean AS has_bot_byok,
    (
      SELECT count(*)::int
      FROM ai_recommendations r
      WHERE r.tenant_id = t.id AND r.created_at >= NOW() - INTERVAL '7 days'
    ) AS recs_7d,
    (
      SELECT count(*)::int
      FROM ai_recommendations r
      WHERE r.tenant_id = t.id AND lower(COALESCE(r.status, '')) IN ('pending', 'new', 'active', 'open')
    ) AS recs_pending,
    (
      SELECT count(*)::int
      FROM ai_daily_briefings b
      WHERE b.tenant_id = t.id
        AND b.created_at >= NOW() - INTERVAL '7 days'
        AND lower(COALESCE(b.delivery_status, '')) IN ('sent', 'delivered', 'ok')
    ) AS briefings_sent_7d,
    (
      SELECT count(*)::int
      FROM ai_daily_briefings b
      WHERE b.tenant_id = t.id
        AND b.created_at >= NOW() - INTERVAL '7 days'
        AND lower(COALESCE(b.delivery_status, '')) IN ('failed', 'error')
    ) AS briefings_failed_7d,
    (
      SELECT count(*)::int
      FROM ai_bot_daily_directives d
      WHERE d.tenant_id = t.id
        AND lower(COALESCE(d.status, '')) IN ('pending', 'draft', 'pending_approval')
    ) AS directives_pending,
    (
      SELECT count(*)::int
      FROM partner_offer_recommendations po
      WHERE po.tenant_id = t.id AND po.generated_at >= NOW() - INTERVAL '7 days'
    ) AS partner_offers_7d
  FROM tenants t
  LEFT JOIN tenant_ai_profiles p ON p.tenant_id = t.id
  ORDER BY t.created_at DESC;
$$;

-- 5. Kill-switch AI Advisor & update batas token advisor per tenant
CREATE OR REPLACE FUNCTION super_admin_set_ai_advisor_state(
  p_tenant_id UUID,
  p_advisor_enabled BOOLEAN DEFAULT NULL,
  p_update_cap BOOLEAN DEFAULT FALSE,
  p_monthly_cap INTEGER DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM set_config('app.current_tenant_id', p_tenant_id::text, true);

  UPDATE tenant_ai_profiles
  SET
    advisor_enabled = COALESCE(p_advisor_enabled, advisor_enabled),
    monthly_advisor_token_cap = CASE
      WHEN p_update_cap THEN p_monthly_cap
      ELSE monthly_advisor_token_cap
    END,
    updated_at = NOW()
  WHERE tenant_id = p_tenant_id;

  RETURN FOUND;
END;
$$;

-- 6. Cabut EXECUTE dari PUBLIC dan berikan hanya ke crm_app
REVOKE ALL ON FUNCTION super_admin_list_erp_integrations() FROM PUBLIC;
REVOKE ALL ON FUNCTION super_admin_list_external_api_stats() FROM PUBLIC;
REVOKE ALL ON FUNCTION super_admin_list_external_api_errors(INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION super_admin_list_ai_governance() FROM PUBLIC;
REVOKE ALL ON FUNCTION super_admin_set_ai_advisor_state(UUID, BOOLEAN, BOOLEAN, INTEGER) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT EXECUTE ON FUNCTION super_admin_list_erp_integrations() TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_list_external_api_stats() TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_list_external_api_errors(INTEGER) TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_list_ai_governance() TO crm_app;
    GRANT EXECUTE ON FUNCTION super_admin_set_ai_advisor_state(UUID, BOOLEAN, BOOLEAN, INTEGER) TO crm_app;
  END IF;
END
$$;