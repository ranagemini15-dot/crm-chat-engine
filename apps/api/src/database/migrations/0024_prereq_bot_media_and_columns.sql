-- Migration 0024 (prereq): Reconcile bot_media_library, core missing columns, and soft-delete prereqs
-- Runs strictly after 0024_partner_offer_recommendations.sql and before 0024_super_admin_erp_ai_hub.sql.
-- Safe and idempotent on both fresh server databases and existing databases.

-- 1. Create bot_media_library if missing (referenced by ALTER TABLE in 0025_contacts_groups_soft_delete_audit.sql)
CREATE TABLE IF NOT EXISTS bot_media_library (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bot_role VARCHAR(32) NOT NULL DEFAULT 'bot_sales',
  title VARCHAR(200) NOT NULL,
  description TEXT,
  keywords TEXT,
  media_type VARCHAR(24) NOT NULL DEFAULT 'document',
  mime_type VARCHAR(120) NOT NULL DEFAULT 'application/pdf',
  file_name VARCHAR(255) NOT NULL,
  file_path TEXT NOT NULL,
  fallback_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ai_summary TEXT
);

ALTER TABLE bot_media_library ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_media_library FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_bot_media_library ON bot_media_library;
CREATE POLICY tenant_isolation_bot_media_library ON bot_media_library
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 2. Reconcile missing columns present in schema.ts & dev DB
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS encrypted_ai_api_key TEXT,
  ADD COLUMN IF NOT EXISTS ai_api_keys JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS quick_replies JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS assigned_agent_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ticket_status VARCHAR(24) NOT NULL DEFAULT 'open',
  ADD COLUMN IF NOT EXISTS internal_notes JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 3. Soft-delete prerequisites referenced by 0024_super_admin_erp_ai_hub.sql (also IF NOT EXISTS in 0025)
ALTER TABLE bot_configs
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES users(id) ON DELETE SET NULL;

-- 4. Application role grants (least-privilege non-superuser crm_app)
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE bot_media_library TO crm_app;
  END IF;
END
$$;
