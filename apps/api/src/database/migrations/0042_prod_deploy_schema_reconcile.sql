-- Migration 0042: Production deploy final schema reconciliation & safety net
-- Ensures required extensions, bot_media_library lookup index, and crm_app role grants
-- are present idempotently on both fresh server deploys and existing server upgrades.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- Ensure lookup index exists for active bot media per tenant/role
CREATE INDEX IF NOT EXISTS idx_bot_media_library_lookup
  ON bot_media_library (tenant_id, bot_role, is_active)
  WHERE deleted_at IS NULL;

-- Ensure crm_app has required runtime privileges on public schema (no SUPERUSER / no BYPASSRLS)
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT USAGE ON SCHEMA public TO crm_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO crm_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_app;
  END IF;
END
$$;
