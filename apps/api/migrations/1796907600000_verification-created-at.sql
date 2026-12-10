-- Up Migration
-- Face check sessions start as a row with no result. created_at lets the API cap how many
-- sessions one member can start (each one costs a vendor call) and lets later steps expire
-- sessions that never finish.

ALTER TABLE verifications ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();

-- Down Migration

ALTER TABLE verifications DROP COLUMN created_at;
