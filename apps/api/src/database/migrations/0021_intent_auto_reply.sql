-- Migration 0021: Add per-tenant dynamic auto_reply_template to bot_intent_rules (0-token instant replies)
ALTER TABLE bot_intent_rules
  ADD COLUMN IF NOT EXISTS auto_reply_template TEXT;
