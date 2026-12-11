import {
  checkAge,
  DEFAULT_PREFERENCES,
  pickDailyCandidates,
  reasonForCandidate,
} from '@uk-dating-app/shared';
import type {
  AvailabilitySlot,
  MatchProfile,
  Preferences,
  RelationshipGoal,
} from '@uk-dating-app/shared';
import type { Pool } from 'pg';
import type { FieldKeyProvider } from '../crypto/field-encryption.js';
import { getMeetingPreference } from '../database/special-category.js';

interface MemberRow {
  id: string;
  dob: string;
  goal: RelationshipGoal;
  interests: string[];
  availability: AvailabilitySlot[];
  lat: number;
  lng: number;
  age_min: number | null;
  age_max: number | null;
  distance_km: number | null;
  goals: RelationshipGoal[] | null;
  dealbreakers: Preferences['dealbreakers'] | null;
}

// Builds each member's daily batch (spec section 3, feature 4) and stores it so every pick can be
// explained later. It runs as trusted server code on the owner connection, never as a member, and
// it is the only writer of `daily_batches`. It logs nothing about members.
export class DailyBatchService {
  constructor(
    private readonly pool: Pool,
    private readonly keys: FieldKeyProvider,
  ) {}

  // Builds today's batch for every verified member. Returns how many batches were stored.
  // ponytail: loads every verified member into memory for every run; shard by area (ST_DWithin)
  // once there are more members than fit comfortably.
  async buildAll(batchDate: string, now: Date = new Date()): Promise<number> {
    const members = await this.loadMembers(now);
    let stored = 0;
    for (const viewer of members) {
      // ponytail: blocks arrive with T19 (the `blocks` table does not exist yet); T19 must pass
      // each member's blocked ids here.
      const picked = pickDailyCandidates(viewer, members, new Set());
      if (picked.length === 0) {
        continue;
      }
      stored += await this.store(
        viewer.id,
        batchDate,
        picked.map((candidate) => ({
          id: candidate.id,
          reason: reasonForCandidate(viewer, candidate),
        })),
      );
    }
    return stored;
  }

  // First batch of the day wins, so running twice never changes what a member has already seen.
  // A member with no candidates gets no row, so a later run (after they finish their profile) can
  // still fill it.
  private async store(
    userId: string,
    batchDate: string,
    picks: { id: string; reason: string }[],
  ): Promise<number> {
    const { rowCount } = await this.pool.query(
      `INSERT INTO daily_batches (user_id, batch_date, candidate_ids, reasons)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, batch_date) DO NOTHING`,
      [
        userId,
        batchDate,
        picks.map((pick) => pick.id),
        JSON.stringify(Object.fromEntries(picks.map((pick) => [pick.id, pick.reason]))),
      ],
    );
    return rowCount ?? 0;
  }

  private async loadMembers(now: Date): Promise<MatchProfile[]> {
    const { rows } = await this.pool.query<MemberRow>(
      `SELECT u.id, u.dob::text AS dob, p.goal, p.interests, p.availability,
              ST_Y(p.location::geometry) AS lat, ST_X(p.location::geometry) AS lng,
              pr.age_min, pr.age_max, pr.distance_km, pr.goals, pr.dealbreakers
         FROM users u
         JOIN profiles p ON p.user_id = u.id
         LEFT JOIN preferences pr ON pr.user_id = u.id
        WHERE u.status = 'verified' AND p.location IS NOT NULL
        ORDER BY u.id`,
    );
    const members: MatchProfile[] = [];
    for (const row of rows) {
      const age = checkAge(row.dob, now);
      if (age.status !== 'adult') {
        continue;
      }
      members.push({
        id: row.id,
        status: 'verified',
        ageYears: age.age,
        lat: row.lat,
        lng: row.lng,
        goal: row.goal,
        interests: row.interests,
        availability: row.availability,
        // A member who never saved preferences gets the defaults.
        preferences:
          row.age_min === null || row.age_max === null || row.distance_km === null
            ? DEFAULT_PREFERENCES
            : {
                ageMin: row.age_min,
                ageMax: row.age_max,
                distanceKm: row.distance_km,
                goals: row.goals ?? [],
                dealbreakers: row.dealbreakers ?? [],
              },
        meeting: await getMeetingPreference(this.pool, this.keys, row.id),
      });
    }
    return members;
  }
}
