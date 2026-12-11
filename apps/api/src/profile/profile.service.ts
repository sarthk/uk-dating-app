import type { MeResponse, RelationshipGoal, UpdateProfileBody } from '@uk-dating-app/shared';
import type { Pool, PoolClient } from 'pg';
import { withUser } from '../database/with-user.js';

export type UpdateProfileResult =
  | { outcome: 'updated'; me: MeResponse }
  // First save of a profile: a display name and a goal are both needed to create it.
  | { outcome: 'incomplete' }
  | { outcome: 'no_such_member' };

interface MeRow {
  id: string;
  status: MeResponse['status'];
  display_name: string | null;
  bio: string | null;
  goal: RelationshipGoal | null;
}

function toMe(row: MeRow): MeResponse {
  return {
    id: row.id,
    status: row.status,
    profile:
      row.display_name === null || row.goal === null
        ? null
        : { displayName: row.display_name, bio: row.bio, goal: row.goal },
  };
}

async function readMe(client: PoolClient, userId: string): Promise<MeRow | null> {
  const { rows } = await client.query<MeRow>(
    `SELECT u.id, u.status, p.display_name, p.bio, p.goal
     FROM users u
     LEFT JOIN profiles p ON p.user_id = u.id
     WHERE u.id = $1`,
    [userId],
  );
  return rows[0] ?? null;
}

// A member's own profile. Everything runs as that member (withUser), so row-level security, not
// just this code, stops it touching anyone else's rows. Nothing here is ever logged.
export class ProfileService {
  constructor(private readonly pool: Pool) {}

  getMe(userId: string): Promise<MeResponse | null> {
    return withUser(this.pool, userId, async (client) => {
      const row = await readMe(client, userId);
      return row === null ? null : toMe(row);
    });
  }

  // Changes only the fields sent. The first save creates the profile and so needs a display name
  // and a goal; after that either can be changed but the goal can never be removed.
  updateMe(userId: string, body: UpdateProfileBody): Promise<UpdateProfileResult> {
    return withUser(this.pool, userId, async (client) => {
      const current = await readMe(client, userId);
      if (current === null) {
        return { outcome: 'no_such_member' } as const;
      }

      if (current.display_name === null) {
        if (body.displayName === undefined || body.goal === undefined) {
          return { outcome: 'incomplete' } as const;
        }
        // ON CONFLICT covers two first saves racing: the second becomes an ordinary update.
        await client.query(
          `INSERT INTO profiles (user_id, display_name, bio, goal)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (user_id) DO UPDATE
             SET display_name = EXCLUDED.display_name,
                 goal = EXCLUDED.goal,
                 bio = CASE WHEN $5::boolean THEN EXCLUDED.bio ELSE profiles.bio END`,
          [userId, body.displayName, body.bio ?? null, body.goal, body.bio !== undefined],
        );
      } else {
        await client.query(
          `UPDATE profiles
           SET display_name = COALESCE($2, display_name),
               goal = COALESCE($3, goal),
               bio = CASE WHEN $4::boolean THEN $5 ELSE bio END
           WHERE user_id = $1`,
          [
            userId,
            body.displayName ?? null,
            body.goal ?? null,
            body.bio !== undefined,
            body.bio ?? null,
          ],
        );
      }

      const updated = await readMe(client, userId);
      return updated === null
        ? ({ outcome: 'no_such_member' } as const)
        : ({ outcome: 'updated', me: toMe(updated) } as const);
    });
  }
}
