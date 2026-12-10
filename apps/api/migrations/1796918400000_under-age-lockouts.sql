-- Up Migration
-- Someone who has just declared a date of birth under 18 cannot try again with another date a
-- second later (spec §3: no under-18 account can reach other profiles). This remembers only the
-- keyed phone hash (the same hash as otp_challenges, so no phone number is stored) and when the
-- lockout ends. The date of birth is never stored. Touched only by trusted server code before
-- anyone is signed in, so members (app_user) get no access at all.

CREATE TABLE under_age_lockouts (
  phone_hash    text PRIMARY KEY,
  locked_until  timestamptz NOT NULL
);
ALTER TABLE under_age_lockouts ENABLE ROW LEVEL SECURITY;

-- Down Migration

DROP TABLE under_age_lockouts;
