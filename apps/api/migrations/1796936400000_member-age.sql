-- Up Migration
-- Lets a verified member see another verified member's age on a card, and nothing more: members
-- cannot read other members' `users` rows, so the date of birth never leaves the database. The
-- same visibility check as profiles applies, so a pending, suspended or signed-out viewer, or a
-- pending or suspended owner, gets null.

CREATE FUNCTION app_member_age(owner_id uuid) RETURNS integer
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT CASE WHEN app_can_see_member(owner_id)
                THEN date_part('year', age((now() AT TIME ZONE 'Europe/London')::date, dob))::integer
           END
      FROM users WHERE id = owner_id
  $$;

REVOKE EXECUTE ON FUNCTION app_member_age(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_member_age(uuid) TO app_user;

-- Down Migration

REVOKE EXECUTE ON FUNCTION app_member_age(uuid) FROM app_user;
DROP FUNCTION app_member_age(uuid);
