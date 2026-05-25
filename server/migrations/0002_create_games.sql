CREATE TABLE games (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  players          UUID[] NOT NULL,
  scores           JSONB NOT NULL,
  winner_id        UUID REFERENCES users(id),
  duration_seconds INTEGER,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
