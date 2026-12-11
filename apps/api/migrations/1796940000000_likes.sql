-- Up Migration
-- Likes (spec sections 2 and 8): free, one per pair, with an optional short comment. A member can
-- only like someone they are allowed to see (verified, as a verified member), and only as
-- themselves. They read the likes they sent (so the daily cap can be counted) and the likes they
-- received from members who are still visible. Nobody can edit or delete a like through the app.
-- The daily cap is enforced by the API (T14.1b), not here, so the owner can change it by config.

CREATE TABLE likes (
  from_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  to_id       uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  comment     text CHECK (comment IS NULL OR char_length(comment) BETWEEN 1 AND 300),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (from_id, to_id),
  CHECK (from_id <> to_id)
);

CREATE INDEX likes_to_id_created_at ON likes (to_id, created_at DESC);
CREATE INDEX likes_from_id_created_at ON likes (from_id, created_at);

ALTER TABLE likes ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON likes TO app_user;

CREATE POLICY likes_select_sent ON likes
  FOR SELECT TO app_user USING (from_id = app_current_user_id());
CREATE POLICY likes_select_received ON likes
  FOR SELECT TO app_user USING (to_id = app_current_user_id() AND app_can_see_member(from_id));
CREATE POLICY likes_insert_own ON likes
  FOR INSERT TO app_user
  WITH CHECK (from_id = app_current_user_id() AND app_can_see_member(to_id));

-- Down Migration

DROP POLICY likes_insert_own ON likes;
DROP POLICY likes_select_received ON likes;
DROP POLICY likes_select_sent ON likes;
DROP TABLE likes;
