-- Account purge (AD31, D29): set once a soft-deleted account has been anonymised.
ALTER TABLE users ADD COLUMN purged_at TIMESTAMPTZ;
