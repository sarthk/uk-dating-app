import type { Pool } from 'pg';
import { withUser } from '../database/with-user.js';
import { ukBatchDate } from './daily-batch-queue.js';

export interface DailyMatchCard {
  id: string;
  displayName: string;
  age: number;
  bio: string | null;
  goal: string;
  interests: string[];
  photos: string[];
  reason: string;
}

export interface DailyMatches {
  date: string;
  matches: DailyMatchCard[];
}

interface CardRow {
  id: string;
  display_name: string;
  age: number;
  bio: string | null;
  goal: string;
  interests: string[];
  photos: string[];
  reason: string | null;
}

// Today's batch for the signed-in member, with the reason on each card. It runs as that member
// (withUser), so row-level security hides any pick who is no longer verified and any photo that
// has not passed moderation, even if they were verified when the batch was built. Nothing here
// is logged.
// Age comes from app_member_age, so the date of birth itself is never readable by members.
export class DailyMatchesService {
  constructor(private readonly pool: Pool) {}

  async today(userId: string, now: Date = new Date()): Promise<DailyMatches> {
    const date = ukBatchDate(now);
    const matches = await withUser(this.pool, userId, async (client) => {
      const { rows } = await client.query<CardRow>(
        `SELECT p.user_id AS id, p.display_name, app_member_age(p.user_id) AS age, p.bio, p.goal, p.interests,
                COALESCE((SELECT array_agg(ph.url ORDER BY ph.position)
                            FROM photos ph WHERE ph.user_id = p.user_id), '{}') AS photos,
                b.reasons ->> p.user_id::text AS reason
           FROM daily_batches b
           JOIN LATERAL unnest(b.candidate_ids) WITH ORDINALITY AS c(id, n) ON true
           JOIN profiles p ON p.user_id = c.id
          WHERE b.user_id = $1 AND b.batch_date = $2
          ORDER BY c.n`,
        [userId, date],
      );
      return rows;
    });
    return {
      date,
      matches: matches.map((row) => ({
        id: row.id,
        displayName: row.display_name,
        age: row.age,
        bio: row.bio,
        goal: row.goal,
        interests: row.interests,
        photos: row.photos,
        reason: row.reason ?? '',
      })),
    };
  }
}
