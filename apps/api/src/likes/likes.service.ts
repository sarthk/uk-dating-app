import { HttpException, HttpStatus, NotFoundException } from '@nestjs/common';
import type { LikeBody, LikeResponse } from '@uk-dating-app/shared';
import type { Pool } from 'pg';
import { withUser } from '../database/with-user.js';

// Sends a like as the signed-in member. Row-level security decides who can be liked (verified
// members only, and only by a verified member), so a pending, suspended or unknown id all get the
// same answer. The comment is never logged. The per-member advisory lock makes the daily count
// and the insert one step, so two likes sent together cannot both slip under the cap.
export class LikesService {
  constructor(
    private readonly pool: Pool,
    private readonly dailyCap: number,
  ) {}

  like(userId: string, body: LikeBody): Promise<LikeResponse> {
    return withUser(this.pool, userId, async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('likes:' || $1, 0))", [
        userId,
      ]);
      if (body.memberId === userId) throw new NotFoundException('That member is not available.');
      const visible = await client.query<{ ok: boolean }>('SELECT app_can_see_member($1) AS ok', [
        body.memberId,
      ]);
      if (!visible.rows[0]?.ok) throw new NotFoundException('That member is not available.');

      const { rows } = await client.query<{ sent_today: number; already: boolean }>(
        `SELECT count(*) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/London')
                                                      AT TIME ZONE 'Europe/London')::int AS sent_today,
                COALESCE(bool_or(to_id = $1), false) AS already
           FROM likes WHERE from_id = app_current_user_id()`,
        [body.memberId],
      );
      const { sent_today: sentToday, already } = rows[0] ?? { sent_today: 0, already: false };
      // Liking someone again changes nothing and does not use up another like.
      if (already) return { remainingToday: Math.max(0, this.dailyCap - sentToday) };
      if (sentToday >= this.dailyCap) {
        throw new HttpException(
          `You have used all ${this.dailyCap} likes for today. You get more at midnight.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      await client.query('INSERT INTO likes (from_id, to_id, comment) VALUES ($1, $2, $3)', [
        userId,
        body.memberId,
        body.comment ?? null,
      ]);
      return { remainingToday: this.dailyCap - sentToday - 1 };
    });
  }
}
