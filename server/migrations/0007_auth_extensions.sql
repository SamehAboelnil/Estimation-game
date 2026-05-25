-- Extend users table with auth-related fields
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS avatar_url    TEXT,
    ADD COLUMN IF NOT EXISTS nickname      TEXT,
    ADD COLUMN IF NOT EXISTS deleted_at    TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS tier          TEXT NOT NULL DEFAULT 'free',
    ADD COLUMN IF NOT EXISTS online_status TEXT NOT NULL DEFAULT 'online',
    ADD COLUMN IF NOT EXISTS games_played  INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS games_won     INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS best_streak   INTEGER NOT NULL DEFAULT 0;

-- OAuth providers linked to a user
CREATE TABLE IF NOT EXISTS user_oauth_providers (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider    TEXT NOT NULL,   -- 'google' | 'apple'
    provider_id TEXT NOT NULL,   -- subject from ID token
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(provider, provider_id)
);

-- Hashed refresh tokens stored in DB (alternative to Redis-only storage)
-- We keep Redis as primary; this table enables audit / forced-logout-all.
CREATE TABLE IF NOT EXISTS refresh_tokens (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
