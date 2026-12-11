-- Up Migration
-- Who a member is and who they want to meet (issue #50). It implies sexual orientation, so it is
-- special category data: AES-GCM ciphertext in the owner-only `profile_private` table, whose
-- row-level security and grants already cover new columns.

ALTER TABLE profile_private
  ADD COLUMN match_category_encrypted bytea,
  ADD COLUMN want_to_meet_encrypted bytea;

-- Down Migration

ALTER TABLE profile_private
  DROP COLUMN want_to_meet_encrypted,
  DROP COLUMN match_category_encrypted;
