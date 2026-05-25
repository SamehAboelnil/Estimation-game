CREATE TABLE user_inventory (
  user_id     UUID REFERENCES users(id),
  item_id     UUID REFERENCES store_items(id),
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, item_id)
);
