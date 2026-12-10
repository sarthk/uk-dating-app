-- Up Migration
-- How many sign-in codes have been requested for a phone number in the current window, so one
-- number cannot be used to flood someone with texts or to burn through SMS credit. Keyed by the same
-- keyed hash as otp_challenges, so no phone number is stored. It is a table rather than memory so
-- the limit holds across API instances, and it is updated with one atomic upsert so parallel
-- requests cannot slip past it. Touched only by trusted server code before anyone is signed in,
-- so members (app_user) get no access at all.

CREATE TABLE otp_request_limits (
  phone_hash    text PRIMARY KEY,
  window_start  timestamptz NOT NULL,
  requests      smallint NOT NULL
);
ALTER TABLE otp_request_limits ENABLE ROW LEVEL SECURITY;

-- Down Migration

DROP TABLE otp_request_limits;
