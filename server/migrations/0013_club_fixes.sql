-- CLUBS1 C1b: one definition of a live member, and a withdrawn state for declined asks.
CREATE VIEW live_club_members AS        -- stored owner or member whose account is neither deleted nor purged
  SELECT cm.club_id, cm.user_id, cm.status, cm.since, u.username
  FROM club_members cm
  JOIN users u ON u.id = cm.user_id AND u.deleted_at IS NULL AND u.purged_at IS NULL
  WHERE cm.status IN ('owner', 'member');

ALTER TABLE club_members DROP CONSTRAINT club_members_status_check;
ALTER TABLE club_members ADD CONSTRAINT club_members_status_check
  CHECK (status IN ('owner','member','asked','declined','blocked','withdrawn'));
