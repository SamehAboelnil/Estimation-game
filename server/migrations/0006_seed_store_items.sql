-- Phase 4: seed initial store items
INSERT INTO store_items (name, type, price_coins, price_usd, metadata) VALUES
  ('Classic Blue Deck',    'card_deck',   0,    NULL, '{"color": "#3498db"}'),
  ('Desert Gold Deck',     'card_deck',   500,  NULL, '{"color": "#f1c40f"}'),
  ('Midnight Dark Deck',   'card_deck',   500,  NULL, '{"color": "#2c3e50"}'),
  ('Emerald Table',        'background',  750,  NULL, '{"color": "#27ae60"}'),
  ('Royal Purple Table',   'background',  750,  NULL, '{"color": "#8e44ad"}'),
  ('500 Coins',            'coins',       NULL, 0.99, '{"coins": 500}'),
  ('2000 Coins',           'coins',       NULL, 3.99, '{"coins": 2000}'),
  ('Gold Avatar Frame',    'avatar_item', 1000, NULL, '{"frame": "gold"}'),
  ('Diamond Avatar Frame', 'avatar_item', NULL, 1.99, '{"frame": "diamond"}')
ON CONFLICT DO NOTHING;
