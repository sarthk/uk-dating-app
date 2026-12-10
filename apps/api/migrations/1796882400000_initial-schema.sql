-- Up Migration
-- First schema: users, profiles, photos, verifications, preferences (docs/spec.md section 8).
-- Special category columns (gender, orientation, verification result) are bytea and hold
-- ciphertext only. T04 adds the encryption helpers and row-level security; until then they stay NULL.

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE users (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_hash  text NOT NULL UNIQUE,
  dob         date NOT NULL,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'suspended')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON COLUMN users.phone_hash IS 'Hash of the phone number. The number itself is never stored.';
COMMENT ON COLUMN users.dob IS 'Used only for the 18+ check and for showing age.';

CREATE TABLE profiles (
  user_id               uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  display_name          text NOT NULL,
  bio                   text,
  prompts               jsonb NOT NULL DEFAULT '[]'::jsonb,
  goal                  text NOT NULL,
  gender_encrypted      bytea,
  orientation_encrypted bytea,
  visibility            jsonb NOT NULL DEFAULT '{}'::jsonb,
  location              geography(Point, 4326),
  -- Spec section 6: location is stored rounded to about 1 km (two decimal places).
  CONSTRAINT profiles_location_rounded CHECK (
    location IS NULL
    OR (
      round(ST_X(location::geometry)::numeric, 2) = ST_X(location::geometry)::numeric
      AND round(ST_Y(location::geometry)::numeric, 2) = ST_Y(location::geometry)::numeric
    )
  )
);
CREATE INDEX profiles_location_idx ON profiles USING gist (location);

CREATE TABLE photos (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  url                 text NOT NULL,
  position            smallint NOT NULL CHECK (position BETWEEN 1 AND 6),
  moderation_status   text NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending', 'approved', 'rejected')),
  ai_generated_score  numeric(4, 3) CHECK (ai_generated_score BETWEEN 0 AND 1),
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, position)
);
COMMENT ON TABLE photos IS 'At most 6 per user (position 1 to 6). Rejected photos are never served.';

CREATE TABLE verifications (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  method            text NOT NULL,
  vendor_ref        text,
  result_encrypted  bytea,
  checked_at        timestamptz
);
CREATE INDEX verifications_user_id_idx ON verifications (user_id);
COMMENT ON TABLE verifications IS 'Verification result and vendor reference only. Raw selfie video is never stored.';

CREATE TABLE preferences (
  user_id       uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  age_min       smallint NOT NULL DEFAULT 18 CHECK (age_min >= 18),
  age_max       smallint NOT NULL DEFAULT 99,
  distance_km   smallint NOT NULL DEFAULT 25 CHECK (distance_km > 0),
  goals         text[] NOT NULL DEFAULT '{}',
  dealbreakers  text[] NOT NULL DEFAULT '{}' CHECK (cardinality(dealbreakers) <= 2),
  CONSTRAINT preferences_age_range CHECK (age_max >= age_min)
);

-- Down Migration

DROP TABLE preferences;
DROP TABLE verifications;
DROP TABLE photos;
DROP TABLE profiles;
DROP TABLE users;
-- The postgis extension is left in place: other tools may rely on it.
