-- Up Migration
-- Row-level security works on rows, not columns, so gender and orientation move out of
-- profiles into their own table. T04.3 makes it owner-only, and any later policy that lets
-- other members see a profile row can then never expose special category data.
-- Both columns hold AES-GCM ciphertext (see src/crypto/field-encryption.ts), never plaintext.

CREATE TABLE profile_private (
  user_id                uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  gender_encrypted       bytea,
  orientation_encrypted  bytea
);
COMMENT ON TABLE profile_private IS 'Special category data (UK GDPR). Ciphertext only; owner-only access.';

INSERT INTO profile_private (user_id, gender_encrypted, orientation_encrypted)
SELECT user_id, gender_encrypted, orientation_encrypted
FROM profiles
WHERE gender_encrypted IS NOT NULL OR orientation_encrypted IS NOT NULL;

ALTER TABLE profiles
  DROP COLUMN gender_encrypted,
  DROP COLUMN orientation_encrypted;

COMMENT ON COLUMN verifications.result_encrypted IS 'AES-GCM ciphertext of the verification result. Ciphertext only.';

-- Down Migration

ALTER TABLE profiles
  ADD COLUMN gender_encrypted bytea,
  ADD COLUMN orientation_encrypted bytea;

UPDATE profiles
SET gender_encrypted = profile_private.gender_encrypted,
    orientation_encrypted = profile_private.orientation_encrypted
FROM profile_private
WHERE profile_private.user_id = profiles.user_id;

DROP TABLE profile_private;
COMMENT ON COLUMN verifications.result_encrypted IS NULL;
