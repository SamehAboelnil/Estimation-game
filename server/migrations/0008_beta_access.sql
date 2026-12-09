-- Closed-beta flag (AD22): Quick Join matches only users with beta access.
ALTER TABLE users ADD COLUMN beta_access BOOLEAN NOT NULL DEFAULT false;
