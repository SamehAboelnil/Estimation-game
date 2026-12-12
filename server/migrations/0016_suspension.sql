-- A2 (ADMIN1): account suspension. NULL = active. The reason lives in the staff log only (A3).
ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ;
