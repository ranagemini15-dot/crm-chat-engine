-- Migration 0002: Phase 2 columns for broadcast CTA tracking and campaign throttling
ALTER TABLE broadcast_logs
  ADD COLUMN IF NOT EXISTS cta_action_id VARCHAR(128);

ALTER TABLE broadcast_campaigns
  ADD COLUMN IF NOT EXISTS throttle_config JSONB,
  ADD COLUMN IF NOT EXISTS channel_id UUID REFERENCES wa_channels(id) ON DELETE SET NULL;
