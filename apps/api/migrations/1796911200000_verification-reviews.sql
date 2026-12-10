-- Up Migration
-- Review queue for face checks that failed (spec section 3, feature 2: failed checks go to a human
-- review queue). One row per failed verification. Row-level security is on with no policy and no
-- grant for app_user, so members can never read or write the queue; only trusted server code and,
-- later, the moderation console (T22) touch it. It holds ids only, no personal data.

CREATE TABLE verification_reviews (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  verification_id  uuid NOT NULL UNIQUE REFERENCES verifications (id) ON DELETE CASCADE,
  user_id          uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'rejected')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  decided_at       timestamptz
);
CREATE INDEX verification_reviews_open_idx ON verification_reviews (created_at) WHERE status = 'open';
COMMENT ON TABLE verification_reviews IS 'Failed face checks waiting for a human decision. Ids and status only.';

ALTER TABLE verification_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON verification_reviews FROM app_user;

-- Down Migration

DROP TABLE verification_reviews;
