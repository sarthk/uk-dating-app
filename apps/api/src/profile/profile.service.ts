import {
  DEFAULT_FIELD_VISIBILITY,
  type AvailabilitySlot,
  type FieldVisibility,
  MeResponse,
  ProfilePrompt,
  RelationshipGoal,
  UpdateProfileBody,
} from '@uk-dating-app/shared';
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
  prompts: ProfilePrompt[] | null;
  interests: string[] | null;
  availability: AvailabilitySlot[] | null;
  visibility: Partial<FieldVisibility> | null;
}

function toMe(row: MeRow): MeResponse {
  return {
    id: row.id,
    status: row.status,
    profile:
      row.display_name === null || row.goal === null
        ? null
        : {
            displayName: row.display_name,
            bio: row.bio,
            goal: row.goal,
            prompts: row.prompts ?? [],
            interests: row.interests ?? [],
            availability: row.availability ?? [],
            visibility: { ...DEFAULT_FIELD_VISIBILITY, ...row.visibility },
          },
  };
}

async function readMe(client: PoolClient, userId: string): Promise<MeRow | null> {
  const { rows } = await client.query<MeRow>(
    `SELECT u.id, u.status, p.display_name, p.bio, p.goal, p.prompts, p.interests, p.availability,
            p.visibility
     FROM users u
     LEFT JOIN profiles p ON p.user_id = u.id
     WHERE u.id = $1`,
    [userId],
  );
  return rows[0] ?? null;
}

// Every column a member may change, with the cast Postgres needs for its value. Column names come
// from this list only, never from the request.
const EDITABLE: ReadonlyArray<{
  key: keyof UpdateProfileBody;
  column: string;
  cast: string;
  toParam: (value: unknown) => unknown;
  // How an update combines the new value with the saved one; the default replaces it.
  combine?: (column: string, value: string) => string;
}> = [
  { key: 'displayName', column: 'display_name', cast: 'text', toParam: (v) => v },
  { key: 'bio', column: 'bio', cast: 'text', toParam: (v) => v },
  { key: 'goal', column: 'goal', cast: 'text', toParam: (v) => v },
  { key: 'prompts', column: 'prompts', cast: 'jsonb', toParam: (v) => JSON.stringify(v) },
  { key: 'interests', column: 'interests', cast: 'text[]', toParam: (v) => v },
  { key: 'availability', column: 'availability', cast: 'jsonb', toParam: (v) => JSON.stringify(v) },
  {
    key: 'visibility',
    column: 'visibility',
    cast: 'jsonb',
    toParam: (v) => JSON.stringify(v),
    // Settings sent are merged into the saved ones, so changing one field keeps the other.
    combine: (column, value) => `${column} || ${value}`,
  },
];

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

      const sent = EDITABLE.filter((field) => body[field.key] !== undefined);
      const params: unknown[] = [userId, ...sent.map((field) => field.toParam(body[field.key]))];
      const value = (index: number) => `$${index + 2}::${(sent[index] as { cast: string }).cast}`;

      if (current.display_name === null) {
        if (body.displayName === undefined || body.goal === undefined) {
          return { outcome: 'incomplete' } as const;
        }
        // ON CONFLICT covers two first saves racing: the second becomes an ordinary update.
        await client.query(
          `INSERT INTO profiles (user_id, ${sent.map((field) => field.column).join(', ')})
           VALUES ($1, ${sent.map((_, index) => value(index)).join(', ')})
           ON CONFLICT (user_id) DO UPDATE
             SET ${sent.map((field) => `${field.column} = ${field.combine?.(`profiles.${field.column}`, `EXCLUDED.${field.column}`) ?? `EXCLUDED.${field.column}`}`).join(', ')}`,
          params,
        );
      } else {
        await client.query(
          `UPDATE profiles
           SET ${sent.map((field, index) => `${field.column} = ${field.combine?.(field.column, value(index)) ?? value(index)}`).join(', ')}
           WHERE user_id = $1`,
          params,
        );
      }

      const updated = await readMe(client, userId);
      return updated === null
        ? ({ outcome: 'no_such_member' } as const)
        : ({ outcome: 'updated', me: toMe(updated) } as const);
    });
  }
}
