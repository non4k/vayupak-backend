-- ============================================================================
-- VAYUPAK BACKEND — Migration 002: Legacy User Columns (tb_user)
-- ============================================================================
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS legacy_id INTEGER UNIQUE,
    ADD COLUMN IF NOT EXISTS first_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS last_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255),
    ADD COLUMN IF NOT EXISTS avatar VARCHAR(500),
    ADD COLUMN IF NOT EXISTS active BOOLEAN DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS block BOOLEAN DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_users_legacy_id ON users(legacy_id);
