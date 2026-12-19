-- Migration 0022: AI CRM Strategist (tenant_ai_profiles & ai_recommendations)

CREATE TABLE IF NOT EXISTS tenant_ai_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  advisor_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  onboarding_dismissed BOOLEAN NOT NULL DEFAULT FALSE,
  industry TEXT,
  business_model VARCHAR(16) NOT NULL DEFAULT 'B2C',
  flagship_products TEXT,
  reorder_cycle_days INTEGER NOT NULL DEFAULT 30,
  priority_goals JSONB NOT NULL DEFAULT '["repeat_order","cold_leads"]'::jsonb,
  brand_tone VARCHAR(16) NOT NULL DEFAULT 'warm',
  business_guardrails TEXT,
  analysis_schedule VARCHAR(24) NOT NULL DEFAULT 'daily_morning',
  monthly_advisor_token_cap INTEGER,
  last_analyzed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tenant_ai_profiles_tenant
  ON tenant_ai_profiles (tenant_id);

ALTER TABLE tenant_ai_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_ai_profiles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON tenant_ai_profiles;
CREATE POLICY tenant_isolation_policy ON tenant_ai_profiles
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

CREATE TABLE IF NOT EXISTS ai_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  category VARCHAR(40) NOT NULL,
  priority VARCHAR(16) NOT NULL DEFAULT 'medium',
  title VARCHAR(200) NOT NULL,
  reasoning TEXT NOT NULL,
  target_summary TEXT NOT NULL,
  recommended_timing TEXT NOT NULL,
  suggested_action_type VARCHAR(40) NOT NULL,
  suggested_action_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  signal_fingerprint VARCHAR(120) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'unread',
  snoozed_until TIMESTAMPTZ,
  toast_shown_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_recommendations_tenant_status
  ON ai_recommendations (tenant_id, status, priority, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_recommendations_fingerprint
  ON ai_recommendations (tenant_id, signal_fingerprint, created_at DESC);

ALTER TABLE ai_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_recommendations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON ai_recommendations;
CREATE POLICY tenant_isolation_policy ON ai_recommendations
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE tenant_ai_profiles TO crm_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ai_recommendations TO crm_app;
  END IF;
END
$$;
