-- Up Migration
-- Verified-only visibility (spec section 2: only verified members are visible, and only verified
-- members can see anyone). Other members' profiles and approved photos become readable through
-- these policies and no other, so every present and future profile query is gated here rather
-- than in each endpoint. Blocks add a further condition in a later task.

-- Reads `users` as its owner, because members cannot read other members' `users` rows. Returns
-- only a yes or no, never a row. A pending, suspended or signed-out viewer, and a pending or
-- suspended owner, all give no.
CREATE FUNCTION app_can_see_member(owner_id uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT EXISTS (
      SELECT 1
        FROM users AS viewer
        JOIN users AS owner ON owner.id = owner_id
       WHERE viewer.id = app_current_user_id()
         AND viewer.status = 'verified'
         AND owner.status = 'verified'
    )
  $$;

REVOKE EXECUTE ON FUNCTION app_can_see_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_can_see_member(uuid) TO app_user;

CREATE POLICY profiles_select_verified ON profiles
  FOR SELECT TO app_user USING (app_can_see_member(user_id));

-- Only photos that passed moderation are ever shown to other members.
CREATE POLICY photos_select_verified_approved ON photos
  FOR SELECT TO app_user
  USING (moderation_status = 'approved' AND app_can_see_member(user_id));

-- Down Migration

DROP POLICY photos_select_verified_approved ON photos;
DROP POLICY profiles_select_verified ON profiles;
REVOKE EXECUTE ON FUNCTION app_can_see_member(uuid) FROM app_user;
DROP FUNCTION app_can_see_member(uuid);
