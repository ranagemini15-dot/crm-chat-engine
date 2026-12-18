-- Migration 0006: Per-tenant external product & price database sources for AI Bot Query Builder
CREATE TABLE IF NOT EXISTS bot_db_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  db_type VARCHAR(32) NOT NULL DEFAULT 'postgresql',
  encrypted_connection_url TEXT NOT NULL,
  table_name VARCHAR(128) NOT NULL,
  name_column VARCHAR(128) NOT NULL,
  price_column VARCHAR(128) NOT NULL,
  stock_column VARCHAR(128),
  description_column VARCHAR(128),
  bot_role VARCHAR(32) NOT NULL DEFAULT 'bot_sales',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bot_db_sources_tenant ON bot_db_sources (tenant_id, bot_role);

ALTER TABLE bot_db_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_db_sources FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON bot_db_sources;
CREATE POLICY tenant_isolation_policy ON bot_db_sources
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE bot_db_sources TO crm_app;
  END IF;
END
$$;
