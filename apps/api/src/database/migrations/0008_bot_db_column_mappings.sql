-- Migration 0008: Dynamic column-to-meaning mappings for any SQL table (Catalog, SO, Shipping, Invoices)
ALTER TABLE bot_db_sources
  ADD COLUMN IF NOT EXISTS column_mappings JSONB;
