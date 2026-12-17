-- Migration 0005: Phase 3 columns for AI lead scoring, handover tracking, login lookup & pgvector index
ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS lead_score INTEGER NOT NULL DEFAULT 0;

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS handover_reason TEXT,
  ADD COLUMN IF NOT EXISTS unread_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_embedding_cosine
  ON knowledge_chunks USING hnsw (embedding vector_cosine_ops);

CREATE OR REPLACE FUNCTION resolve_user_for_login(p_email VARCHAR)
RETURNS TABLE(
  id UUID,
  tenant_id UUID,
  email VARCHAR,
  password_hash TEXT,
  full_name VARCHAR,
  role VARCHAR,
  is_active BOOLEAN
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.id, u.tenant_id, u.email, u.password_hash, u.full_name, u.role, u.is_active
  FROM users u
  WHERE LOWER(u.email) = LOWER(p_email)
  LIMIT 1;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT EXECUTE ON FUNCTION resolve_user_for_login(VARCHAR) TO crm_app;
  END IF;
END
$$;
