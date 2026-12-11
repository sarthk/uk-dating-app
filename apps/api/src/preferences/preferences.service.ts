import {
  DEFAULT_PREFERENCES,
  type Dealbreaker,
  type Preferences,
  type PreferencesBody,
  type RelationshipGoal,
} from '@uk-dating-app/shared';
import type { Pool } from 'pg';
import { withUser } from '../database/with-user.js';

interface PreferencesRow {
  age_min: number;
  age_max: number;
  distance_km: number;
  goals: RelationshipGoal[];
  dealbreakers: Dealbreaker[];
}

function toPreferences(row: PreferencesRow): Preferences {
  return {
    ageMin: row.age_min,
    ageMax: row.age_max,
    distanceKm: row.distance_km,
    goals: row.goals,
    dealbreakers: row.dealbreakers,
  };
}

// A member's own matching preferences. Runs as that member (withUser), so row-level security
// limits it to their own row. Nothing here is logged.
export class PreferencesService {
  constructor(private readonly pool: Pool) {}

  async get(userId: string): Promise<Preferences> {
    return withUser(this.pool, userId, async (client) => {
      const { rows } = await client.query<PreferencesRow>(
        'SELECT age_min, age_max, distance_km, goals, dealbreakers FROM preferences WHERE user_id = $1',
        [userId],
      );
      return rows[0] === undefined ? DEFAULT_PREFERENCES : toPreferences(rows[0]);
    });
  }

  // Replaces the whole set. The upsert is one statement, so two saves arriving together leave
  // one complete set, never a mix.
  async save(userId: string, body: PreferencesBody): Promise<Preferences> {
    return withUser(this.pool, userId, async (client) => {
      const { rows } = await client.query<PreferencesRow>(
        `INSERT INTO preferences (user_id, age_min, age_max, distance_km, goals, dealbreakers)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (user_id) DO UPDATE
           SET age_min = EXCLUDED.age_min, age_max = EXCLUDED.age_max,
               distance_km = EXCLUDED.distance_km, goals = EXCLUDED.goals,
               dealbreakers = EXCLUDED.dealbreakers
         RETURNING age_min, age_max, distance_km, goals, dealbreakers`,
        [userId, body.ageMin, body.ageMax, body.distanceKm, body.goals, body.dealbreakers],
      );
      return toPreferences(rows[0] as PreferencesRow);
    });
  }
}
