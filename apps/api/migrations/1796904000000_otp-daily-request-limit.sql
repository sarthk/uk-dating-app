-- Up Migration
-- A second, longer window per number, so the 10-minute limit cannot simply be repeated all day to
-- text someone's phone over and over or to keep guessing codes. Same row, same atomic upsert.

ALTER TABLE otp_request_limits
  ADD COLUMN day_window_start timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN day_requests     smallint    NOT NULL DEFAULT 0;
UPDATE otp_request_limits SET day_window_start = window_start, day_requests = requests;
ALTER TABLE otp_request_limits
  ALTER COLUMN day_window_start DROP DEFAULT,
  ALTER COLUMN day_requests DROP DEFAULT;

-- Down Migration

ALTER TABLE otp_request_limits DROP COLUMN day_window_start, DROP COLUMN day_requests;
