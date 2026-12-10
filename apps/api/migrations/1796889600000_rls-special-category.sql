-- Up Migration
-- Row-level security for special category data (UK GDPR, spec section 6).
--
-- How it works: user-scoped queries run inside a transaction that does SET LOCAL ROLE app_user
-- and sets app.current_user_id (see src/database/with-user.ts). Policies compare rows to that id.
-- With no id set, no rows match. Trusted server code (migrations, seed, the verification
-- service) uses the connection role, which is not subject to these policies.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN;
  END IF;
END
$$;

-- So the connecting role may SET ROLE app_user (superusers always can).
GRANT app_user TO CURRENT_USER;

CREATE FUNCTION app_current_user_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.current_user_id', true), '')::uuid $$;

GRANT USAGE ON SCHEMA public TO app_user;
GRANT EXECUTE ON FUNCTION app_current_user_id() TO app_user;

-- profile_private: gender and orientation ciphertext. Owner reads and writes their own row only.
ALTER TABLE profile_private ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON profile_private TO app_user;
CREATE POLICY profile_private_select_own ON profile_private
  FOR SELECT TO app_user USING (user_id = app_current_user_id());
CREATE POLICY profile_private_insert_own ON profile_private
  FOR INSERT TO app_user WITH CHECK (user_id = app_current_user_id());
CREATE POLICY profile_private_update_own ON profile_private
  FOR UPDATE TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());

-- verifications: owner may read their own results but never write them (no self-verification).
ALTER TABLE verifications ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON verifications TO app_user;
CREATE POLICY verifications_select_own ON verifications
  FOR SELECT TO app_user USING (user_id = app_current_user_id());

-- Down Migration

DROP POLICY verifications_select_own ON verifications;
ALTER TABLE verifications DISABLE ROW LEVEL SECURITY;
REVOKE ALL ON verifications FROM app_user;

DROP POLICY profile_private_update_own ON profile_private;
DROP POLICY profile_private_insert_own ON profile_private;
DROP POLICY profile_private_select_own ON profile_private;
ALTER TABLE profile_private DISABLE ROW LEVEL SECURITY;
REVOKE ALL ON profile_private FROM app_user;

REVOKE EXECUTE ON FUNCTION app_current_user_id() FROM app_user;
REVOKE USAGE ON SCHEMA public FROM app_user;
DROP FUNCTION app_current_user_id();
-- The app_user role is cluster-wide and may be used by other databases, so it is left in place.
