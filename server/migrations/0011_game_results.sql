-- Results model shared by club rank and the weekly tournament (AD54).
ALTER TABLE games
  ADD COLUMN started_at  TIMESTAMPTZ,
  ADD COLUMN event       TEXT,          -- 'weekly'; NULL = ordinary game
  ADD COLUMN void_reason TEXT;          -- set by hand: the game stops counting everywhere
CREATE INDEX games_event_started ON games (event, started_at) WHERE event IS NOT NULL;

CREATE TABLE game_players (             -- one row per human in a finished game
  game_id    UUID     NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  user_id    UUID     NOT NULL REFERENCES users(id),
  place      SMALLINT NOT NULL CHECK (place BETWEEN 1 AND 4),
  tied       SMALLINT NOT NULL CHECK (tied >= 1 AND place + tied <= 5), -- seats sharing it
  score      INTEGER  NOT NULL,
  left_early BOOLEAN  NOT NULL,
  PRIMARY KEY (game_id, user_id)
);
CREATE INDEX game_players_user ON game_players (user_id);

CREATE VIEW ranked_users AS             -- who may appear in any ranking (D29, D44)
  SELECT id, username FROM users
  WHERE deleted_at IS NULL AND purged_at IS NULL AND username NOT ILIKE 'sim\_%';
