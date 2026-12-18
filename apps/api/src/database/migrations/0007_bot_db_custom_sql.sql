-- Migration 0007: Support custom read-only SQL (JOINs, WHERE) in bot_db_sources
ALTER TABLE bot_db_sources
  ADD COLUMN IF NOT EXISTS custom_sql TEXT,
  ALTER COLUMN table_name DROP NOT NULL,
  ALTER COLUMN name_column DROP NOT NULL,
  ALTER COLUMN price_column DROP NOT NULL;
