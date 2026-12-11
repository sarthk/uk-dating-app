import {
  DEFAULT_FIELD_VISIBILITY,
  type AvailabilitySlot,
  type FieldVisibility,
  MeResponse,
  type MeetingPreference,
  type MeetingPreferenceBody,
  ProfilePrompt,
  RelationshipGoal,
  UpdateProfileBody,
} from '@uk-dating-app/shared';
import type { Pool, PoolClient } from 'pg';
import { lockMemberConsent, type ConsentService } from '../consent/consent.service.js';
import type { FieldKeyProvider } from '../crypto/field-encryption.js';
import {
  getMeetingPreference,
  getPrivateProfile,
  saveMeetingPreference,
  savePrivateField,
} from '../database/special-category.js';
import { withUser } from '../database/with-user.js';

export type UpdateProfileResult =
  | { outcome: 'updated'; me: MeResponse }
  // First save of a profile: a display name and a goal are both needed to create it.
  | { outcome: 'incomplete' }
  // Gender or orientation was sent without a current consent for it.
  | { outcome: 'consent_needed'; field: 'gender' | 'orientation' }
  | { outcome: 'no_such_member' };

export type MeetingPreferenceResult =
  | { outcome: 'saved'; preference: MeetingPreference }
  // These answers imply orientation, so they need a current orientation consent.
  | { outcome: 'consent_needed' };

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

interface PrivateValues {
  gender: string | null;
  orientation: string | null;
}

function toMe(row: MeRow, special: PrivateValues): MeResponse {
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
            ...special,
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
  key: Exclude<keyof UpdateProfileBody, 'gender' | 'orientation'>;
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
  constructor(
    private readonly pool: Pool,
    private readonly keys: FieldKeyProvider,
    private readonly consents: Pick<ConsentService, 'current'>,
  ) {}

  // Gender and orientation are shown only while the member's consent for that field counts.
  private async readSpecial(
    client: PoolClient,
    userId: string,
    consented: { gender: boolean; orientation: boolean },
  ): Promise<PrivateValues> {
    const stored = await getPrivateProfile(client, this.keys, userId);
    return {
      gender: consented.gender ? stored.gender : null,
      orientation: consented.orientation ? stored.orientation : null,
    };
  }

  async getMe(userId: string): Promise<MeResponse | null> {
    const consented = await this.consents.current(userId);
    return withUser(this.pool, userId, async (client) => {
      const row = await readMe(client, userId);
      return row === null ? null : toMe(row, await this.readSpecial(client, userId, consented));
    });
  }

  // Who the member is and who they want to meet. Shown only while their orientation consent counts.
  async getMeetingPreference(userId: string): Promise<MeetingPreference | null> {
    const consented = await this.consents.current(userId);
    if (!consented.orientation) return null;
    return withUser(this.pool, userId, (client) => getMeetingPreference(client, this.keys, userId));
  }

  async setMeetingPreference(
    userId: string,
    body: MeetingPreferenceBody,
  ): Promise<MeetingPreferenceResult> {
    return withUser(this.pool, userId, async (client) => {
      // Same lock as withdrawing consent, so a withdrawal cannot land between check and write.
      await lockMemberConsent(client, userId);
      if (!(await this.consents.current(userId, client)).orientation) {
        return { outcome: 'consent_needed' } as const;
      }
      await saveMeetingPreference(client, this.keys, userId, body);
      return { outcome: 'saved', preference: body } as const;
    });
  }

  // Changes only the fields sent. The first save creates the profile and so needs a display name
  // and a goal; after that either can be changed but the goal can never be removed.
  async updateMe(userId: string, body: UpdateProfileBody): Promise<UpdateProfileResult> {
    const settingSpecial = (['gender', 'orientation'] as const).some(
      (field) => typeof body[field] === 'string',
    );
    return withUser(this.pool, userId, async (client) => {
      // Consent is checked inside this transaction, after taking the lock that withdrawing consent
      // also takes, so a withdrawal cannot land between the check and the write.
      if (settingSpecial) await lockMemberConsent(client, userId);
      const consented = await this.consents.current(userId, client);
      // Clearing a field needs no consent; setting one does.
      for (const field of ['gender', 'orientation'] as const) {
        if (typeof body[field] === 'string' && !consented[field]) {
          return { outcome: 'consent_needed', field } as const;
        }
      }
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
      } else if (sent.length > 0) {
        await client.query(
          `UPDATE profiles
           SET ${sent.map((field, index) => `${field.column} = ${field.combine?.(field.column, value(index)) ?? value(index)}`).join(', ')}
           WHERE user_id = $1`,
          params,
        );
      }

      for (const field of ['gender', 'orientation'] as const) {
        if (body[field] !== undefined) {
          await savePrivateField(client, this.keys, userId, field, body[field]);
        }
      }

      const updated = await readMe(client, userId);
      return updated === null
        ? ({ outcome: 'no_such_member' } as const)
        : ({
            outcome: 'updated',
            me: toMe(updated, await this.readSpecial(client, userId, consented)),
          } as const);
    });
  }
}
