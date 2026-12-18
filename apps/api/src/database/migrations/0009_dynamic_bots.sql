-- Migration 0009: Dynamic bot creation with display_name, description, and channel binding
ALTER TABLE bot_configs
  ADD COLUMN IF NOT EXISTS display_name VARCHAR(120),
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS channel_id UUID REFERENCES wa_channels(id) ON DELETE SET NULL;
