-- Clubs (AD55).
CREATE TABLE clubs (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name_a     SMALLINT NOT NULL,         -- word ids; the client owns the text
  name_b     SMALLINT NOT NULL,
  number     SMALLINT NOT NULL DEFAULT 0 CHECK (number BETWEEN 0 AND 99), -- 0 = none
  emblem     SMALLINT NOT NULL,
  join_mode  TEXT NOT NULL CHECK (join_mode IN ('public','request','private')),
  code       TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE club_members (             -- one row per person and club, whatever their state
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id),
  status  TEXT NOT NULL CHECK (status IN ('owner','member','asked','declined','blocked')),
  since   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (club_id, user_id)
);
CREATE UNIQUE INDEX club_one_owner ON club_members (club_id) WHERE status = 'owner';
CREATE INDEX club_members_user ON club_members (user_id);
ALTER TABLE games ADD COLUMN club_id UUID REFERENCES clubs(id) ON DELETE SET NULL;
CREATE INDEX games_club ON games (club_id, started_at) WHERE club_id IS NOT NULL;
