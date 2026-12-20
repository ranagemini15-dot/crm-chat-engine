-- Migration 0029: Contacts Scale Indexing, Opt-Out Audit, Custom Fields, Dynamic Segments, Notes & Async Import/Export Jobs
-- Strictly additive & backward-compatible. Keeps UNIQUE (tenant_id, phone) intact for existing ON CONFLICT upserts.

CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- 1. Opt-Out compliance & last activity tracking columns on contacts
ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS opt_out_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS opt_out_reason VARCHAR(160),
  ADD COLUMN IF NOT EXISTS opt_out_source VARCHAR(32),
  ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMPTZ;

-- 2. Scale indexes for 100k+ contacts (cursor pagination, GIN tags/metadata, pg_trgm fast search, timeline lookups)
CREATE INDEX IF NOT EXISTS idx_contacts_cursor_updated
  ON contacts (tenant_id, updated_at DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_contacts_optin_active
  ON contacts (tenant_id, opt_in_broadcast, is_active)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_contacts_last_activity
  ON contacts (tenant_id, last_activity_at DESC NULLS LAST)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_contacts_tags_gin
  ON contacts USING GIN (tags);

CREATE INDEX IF NOT EXISTS idx_contacts_metadata_gin
  ON contacts USING GIN (metadata jsonb_path_ops);

CREATE INDEX IF NOT EXISTS idx_contacts_name_trgm
  ON contacts USING GIN (name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_contacts_phone_trgm
  ON contacts USING GIN (phone gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_contacts_email_trgm
  ON contacts USING GIN (email gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_broadcast_logs_contact_created
  ON broadcast_logs (tenant_id, contact_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_conversations_contact_last_msg
  ON conversations (tenant_id, contact_id, last_message_at DESC);

-- 3. Dynamic Custom Field Definitions per tenant
CREATE TABLE IF NOT EXISTS contact_custom_fields (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  field_key VARCHAR(64) NOT NULL,
  label VARCHAR(120) NOT NULL,
  field_type VARCHAR(24) NOT NULL DEFAULT 'text',
  options JSONB NOT NULL DEFAULT '[]',
  is_required BOOLEAN NOT NULL DEFAULT FALSE,
  default_value TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  deleted_at TIMESTAMPTZ,
  deleted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_contact_custom_fields_tenant_key_active
  ON contact_custom_fields (tenant_id, lower(field_key))
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_contact_custom_fields_tenant_sort
  ON contact_custom_fields (tenant_id, sort_order ASC, label ASC)
  WHERE deleted_at IS NULL;

ALTER TABLE contact_custom_fields ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_custom_fields FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON contact_custom_fields;
CREATE POLICY tenant_isolation_policy ON contact_custom_fields
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 4. Saved Dynamic Segments
CREATE TABLE IF NOT EXISTS contact_segments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  match_mode VARCHAR(8) NOT NULL DEFAULT 'all',
  rules JSONB NOT NULL DEFAULT '[]',
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  deleted_at TIMESTAMPTZ,
  deleted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_contact_segments_tenant_name_active
  ON contact_segments (tenant_id, lower(name))
  WHERE deleted_at IS NULL;

ALTER TABLE contact_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_segments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON contact_segments;
CREATE POLICY tenant_isolation_policy ON contact_segments
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 5. Contact Internal Agent Notes (for Activity Timeline)
CREATE TABLE IF NOT EXISTS contact_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  author_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  author_name VARCHAR(150) NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contact_notes_tenant_contact_created
  ON contact_notes (tenant_id, contact_id, created_at DESC);

ALTER TABLE contact_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_notes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON contact_notes;
CREATE POLICY tenant_isolation_policy ON contact_notes
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 6. Async Bulk Import / Export Jobs tracking
CREATE TABLE IF NOT EXISTS contact_import_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  job_type VARCHAR(24) NOT NULL DEFAULT 'import',
  status VARCHAR(24) NOT NULL DEFAULT 'queued',
  file_name VARCHAR(255),
  file_path TEXT,
  duplicate_strategy VARCHAR(16) NOT NULL DEFAULT 'update',
  target_group VARCHAR(120),
  column_mapping JSONB NOT NULL DEFAULT '{}',
  filter_snapshot JSONB NOT NULL DEFAULT '{}',
  total_rows INTEGER NOT NULL DEFAULT 0,
  processed_rows INTEGER NOT NULL DEFAULT 0,
  created_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  error_samples JSONB NOT NULL DEFAULT '[]',
  result_file_path TEXT,
  error_message TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contact_import_jobs_tenant_created
  ON contact_import_jobs (tenant_id, created_at DESC);

ALTER TABLE contact_import_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_import_jobs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON contact_import_jobs;
CREATE POLICY tenant_isolation_policy ON contact_import_jobs
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      contact_custom_fields,
      contact_segments,
      contact_notes,
      contact_import_jobs
    TO crm_app;
  END IF;
END
$$;
