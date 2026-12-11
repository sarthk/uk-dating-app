-- Up Migration
-- Explicit consent for special category data (UK GDPR Articles 7 and 9; spec §6): one row each
-- time a member gives consent for gender, orientation or the face check, with when and under
-- which wording. Withdrawing sets withdrawn_at, so the history stays as proof of what was agreed.
-- Nothing is ever pre-set: no row means no consent. Written only by trusted server code (the
-- member's id comes from their token); a member may read only their own rows.

CREATE TABLE member_consents (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind             text NOT NULL CHECK (kind IN ('gender', 'orientation', 'face_check')),
  wording_version  text NOT NULL,
  given_at         timestamptz NOT NULL DEFAULT now(),
  withdrawn_at     timestamptz
);
-- At most one current (not withdrawn) consent per member and kind.
CREATE UNIQUE INDEX member_consents_current_idx
  ON member_consents (user_id, kind) WHERE withdrawn_at IS NULL;
COMMENT ON TABLE member_consents IS 'Consent records for special category data. Ids, kind and wording version only.';

ALTER TABLE member_consents ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON member_consents TO app_user;
CREATE POLICY member_consents_select_own ON member_consents
  FOR SELECT TO app_user USING (user_id = app_current_user_id());

-- Down Migration

DROP TABLE member_consents;
