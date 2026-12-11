-- FRIENDS1 S1 (AD59): friends, requests and blocks. One row = what `owner` did about `other`.
CREATE TABLE friend_links (
  owner UUID NOT NULL REFERENCES users(id),
  other UUID NOT NULL REFERENCES users(id),
  kind  TEXT NOT NULL CHECK (kind IN ('friend','request','declined','block')),
  since TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner, other),
  CHECK (owner <> other)
);
CREATE INDEX friend_links_other ON friend_links (other);
CREATE INDEX users_username_lower ON users (lower(username));
ALTER TABLE users
  ADD COLUMN friend_code TEXT UNIQUE,
  ADD COLUMN appear_offline BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN allow_invites BOOLEAN NOT NULL DEFAULT true;
