-- Migration 0010: Automated buying-intent follow-up tracking on conversations
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS follow_up_due_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS follow_up_status VARCHAR(32) NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS buying_intent_topic TEXT;

CREATE INDEX IF NOT EXISTS idx_conversations_followup
  ON conversations (tenant_id, follow_up_status, follow_up_due_at);
