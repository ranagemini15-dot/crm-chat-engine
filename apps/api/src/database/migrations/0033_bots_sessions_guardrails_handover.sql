-- Migration 0033: Persistent bot_sessions (RLS), intent match_type, encrypted workflow secrets, and permanent message idempotency

-- 1. Tabel sesi percakapan bot persisten (per conversation_id)
CREATE TABLE IF NOT EXISTS bot_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  bot_role VARCHAR(64),
  flow_id UUID REFERENCES wa_flows(id) ON DELETE SET NULL,
  current_node VARCHAR(128),
  collected_variables JSONB NOT NULL DEFAULT '{}'::jsonb,
  step_count INTEGER NOT NULL DEFAULT 0,
  retry_count INTEGER NOT NULL DEFAULT 0,
  tokens_used INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'active',
  last_interaction_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 minutes'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bot_sessions_tenant_conv
  ON bot_sessions (tenant_id, conversation_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_bot_sessions_active_conv
  ON bot_sessions (tenant_id, conversation_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_bot_sessions_status_expires
  ON bot_sessions (tenant_id, status, expires_at);

ALTER TABLE bot_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_sessions FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS bot_sessions_tenant_isolation ON bot_sessions;
CREATE POLICY bot_sessions_tenant_isolation ON bot_sessions
  USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 2. Tambah match_type pada bot_intent_rules (contains | exact | regex)
ALTER TABLE bot_intent_rules
  ADD COLUMN IF NOT EXISTS match_type VARCHAR(16) NOT NULL DEFAULT 'contains';

-- 3. Tambah encrypted_secrets (AES-256-GCM) pada automation_workflows untuk auth webhook
ALTER TABLE automation_workflows
  ADD COLUMN IF NOT EXISTS encrypted_secrets TEXT;

-- 4. Pastikan kolom external_message_id tersedia, bersihkan duplikat lama, lalu pasang partial unique index
ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS external_message_id VARCHAR(128);

UPDATE messages
SET external_message_id = NULL
WHERE external_message_id = '';

WITH dupes AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY tenant_id, external_message_id
      ORDER BY created_at ASC, id ASC
    ) AS rn
  FROM messages
  WHERE external_message_id IS NOT NULL
)
UPDATE messages m
SET external_message_id = NULL
FROM dupes d
WHERE m.id = d.id AND d.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_external_msg_id
  ON messages (tenant_id, external_message_id)
  WHERE external_message_id IS NOT NULL;

-- 5. Fungsi SECURITY DEFINER untuk cron pembersihan sesi bot kedaluwarsa (aman terhadap RLS)
CREATE OR REPLACE FUNCTION bot_expire_stale_sessions()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE bot_sessions
  SET status = 'expired', updated_at = NOW()
  WHERE status = 'active' AND expires_at < NOW();

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION bot_expire_stale_sessions() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'crm_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE bot_sessions TO crm_app;
    GRANT EXECUTE ON FUNCTION bot_expire_stale_sessions() TO crm_app;
  END IF;
END
$$;
