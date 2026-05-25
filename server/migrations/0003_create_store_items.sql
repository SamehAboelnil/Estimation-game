CREATE TABLE store_items (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  type        TEXT NOT NULL CHECK (type IN ('card_deck','background','avatar_item','coins')),
  price_coins INTEGER,
  price_usd   NUMERIC(6,2),
  metadata    JSONB NOT NULL DEFAULT '{}'
);
