-- Up Migration
-- Owner-only row-level security for the remaining member tables, plus column grants for the
-- fields a member must never set themselves. Other members' profiles and approved photos become
-- visible through later, separate policies (verified-only visibility, blocks), never by default.

-- users: read your own row. status, dob and phone_hash are only ever changed by trusted server
-- code, so nobody can verify themselves, suspend-proof themselves or change their age.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON users TO app_user;
CREATE POLICY users_select_own ON users
  FOR SELECT TO app_user USING (id = app_current_user_id());

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON profiles TO app_user;
CREATE POLICY profiles_select_own ON profiles
  FOR SELECT TO app_user USING (user_id = app_current_user_id());
CREATE POLICY profiles_insert_own ON profiles
  FOR INSERT TO app_user WITH CHECK (user_id = app_current_user_id());
CREATE POLICY profiles_update_own ON profiles
  FOR UPDATE TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());

ALTER TABLE preferences ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON preferences TO app_user;
CREATE POLICY preferences_select_own ON preferences
  FOR SELECT TO app_user USING (user_id = app_current_user_id());
CREATE POLICY preferences_insert_own ON preferences
  FOR INSERT TO app_user WITH CHECK (user_id = app_current_user_id());
CREATE POLICY preferences_update_own ON preferences
  FOR UPDATE TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());

-- photos: a member may add a photo (always starting as pending), reorder or remove their own.
-- They may not set moderation_status or ai_generated_score, and may not change a photo's url
-- once added, otherwise an approved photo could be swapped for an unmoderated one.
ALTER TABLE photos ENABLE ROW LEVEL SECURITY;
GRANT SELECT, DELETE ON photos TO app_user;
GRANT INSERT (user_id, url, position) ON photos TO app_user;
GRANT UPDATE (position) ON photos TO app_user;
CREATE POLICY photos_select_own ON photos
  FOR SELECT TO app_user USING (user_id = app_current_user_id());
CREATE POLICY photos_insert_own ON photos
  FOR INSERT TO app_user WITH CHECK (user_id = app_current_user_id());
CREATE POLICY photos_update_own ON photos
  FOR UPDATE TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());
CREATE POLICY photos_delete_own ON photos
  FOR DELETE TO app_user USING (user_id = app_current_user_id());

-- Down Migration

DROP POLICY photos_delete_own ON photos;
DROP POLICY photos_update_own ON photos;
DROP POLICY photos_insert_own ON photos;
DROP POLICY photos_select_own ON photos;
ALTER TABLE photos DISABLE ROW LEVEL SECURITY;
REVOKE ALL ON photos FROM app_user;

DROP POLICY preferences_update_own ON preferences;
DROP POLICY preferences_insert_own ON preferences;
DROP POLICY preferences_select_own ON preferences;
ALTER TABLE preferences DISABLE ROW LEVEL SECURITY;
REVOKE ALL ON preferences FROM app_user;

DROP POLICY profiles_update_own ON profiles;
DROP POLICY profiles_insert_own ON profiles;
DROP POLICY profiles_select_own ON profiles;
ALTER TABLE profiles DISABLE ROW LEVEL SECURITY;
REVOKE ALL ON profiles FROM app_user;

DROP POLICY users_select_own ON users;
ALTER TABLE users DISABLE ROW LEVEL SECURITY;
REVOKE ALL ON users FROM app_user;
