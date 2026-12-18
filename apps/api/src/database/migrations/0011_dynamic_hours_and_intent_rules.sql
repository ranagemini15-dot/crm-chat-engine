-- Migration 0011: Dynamic tenant business hours & Cekat-style bot_intent_rules table
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS business_hours JSONB NOT NULL DEFAULT '{"startHour":8,"endHour":20,"followUpDelayHours":4}'::jsonb;

CREATE TABLE IF NOT EXISTS bot_intent_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  intent_name VARCHAR(150) NOT NULL,
  trigger_keywords TEXT[] NOT NULL DEFAULT '{}',
  target_bot_role VARCHAR(32) NOT NULL,
  attitude_prompt TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 10,
  source_conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bot_intent_rules_tenant ON bot_intent_rules (tenant_id, is_active, priority DESC);

ALTER TABLE bot_intent_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_intent_rules FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON bot_intent_rules;
CREATE POLICY tenant_isolation_policy ON bot_intent_rules
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE bot_intent_rules TO crm_app;
  END IF;
END
$$;
