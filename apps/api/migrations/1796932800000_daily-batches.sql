-- Up Migration
-- Each member's daily batch of curated candidates (spec section 8): kept so every pick can be
-- explained and audited. Only trusted server code writes it, so members get read access to their
-- own rows and nothing else. `reasons` maps each candidate id to the one-line reason shown on
-- their card. It holds no special category data: the reasons are built from shared interests,
-- free times, goal and nearness only.

CREATE TABLE daily_batches (
  user_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  batch_date     date NOT NULL,
  candidate_ids  uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(candidate_ids) <= 10),
  reasons        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, batch_date)
);

ALTER TABLE daily_batches ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON daily_batches TO app_user;
CREATE POLICY daily_batches_select_own ON daily_batches
  FOR SELECT TO app_user USING (user_id = app_current_user_id());

-- Down Migration

DROP POLICY daily_batches_select_own ON daily_batches;
DROP TABLE daily_batches;
