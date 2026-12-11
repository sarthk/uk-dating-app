-- Up Migration
-- Interests and weekly availability for the profile (docs/spec.md section 3, feature 3). Prompts
-- already live in profiles.prompts. Owner-only access comes from the existing profiles policies
-- and table grants, which cover new columns.

ALTER TABLE profiles
  ADD COLUMN interests text[] NOT NULL DEFAULT '{}' CHECK (cardinality(interests) <= 8),
  ADD COLUMN availability jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(availability) = 'array' AND jsonb_array_length(availability) <= 21);
COMMENT ON COLUMN profiles.availability IS 'Weekly slots like {"day":"sat","part":"morning"}; used to suggest a date time.';

-- Down Migration

ALTER TABLE profiles
  DROP COLUMN availability,
  DROP COLUMN interests;
