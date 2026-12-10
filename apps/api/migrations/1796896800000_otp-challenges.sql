-- Up Migration
-- One-time sign-in codes. Only hashes are stored: no phone number and no code. A challenge is
-- closed when it is used or replaced by a newer request. This table is touched only by trusted
-- server code before anyone is signed in, so members (app_user) get no access at all.

CREATE TABLE otp_challenges (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_hash  text NOT NULL,
  code_hash   text NOT NULL,
  expires_at  timestamptz NOT NULL,
  attempts    smallint NOT NULL DEFAULT 0,
  closed_at   timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX otp_challenges_phone_hash_idx ON otp_challenges (phone_hash, created_at DESC);
ALTER TABLE otp_challenges ENABLE ROW LEVEL SECURITY;

-- Down Migration

DROP TABLE otp_challenges;
