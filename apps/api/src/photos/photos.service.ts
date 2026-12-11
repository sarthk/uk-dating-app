import { randomUUID } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import type { Pool } from 'pg';
import { withUser } from '../database/with-user.js';
import type { PhotoImageType } from './photo-image.js';
import { decidePhoto, type PhotoModerator } from './photo-moderation.js';
import type { PhotoStorage } from './photo-storage.js';

export const MAX_PHOTOS = 6;

export interface UploadedPhoto {
  id: string;
  position: number;
  moderationStatus: 'pending' | 'approved' | 'rejected';
}

export type UploadResult = { outcome: 'added'; photo: UploadedPhoto } | { outcome: 'full' };

export class PhotosService {
  constructor(
    private readonly pool: Pool,
    private readonly storage: PhotoStorage,
    private readonly moderator: PhotoModerator,
  ) {}

  // Adds a photo in the member's first free slot. It always starts as `pending` (the database
  // grants members no way to set a moderation status), then is moderated straight away.
  async upload(userId: string, bytes: Buffer, type: PhotoImageType): Promise<UploadResult> {
    const added = await this.add(userId, bytes, type);
    if (added.outcome === 'full') {
      return added;
    }
    return { outcome: 'added', photo: await this.moderate(added.photo, added.key, bytes) };
  }

  // Moderation runs with the service role (the plain pool): members cannot change their own status.
  // A rejected photo, or one the moderator could not check, is deleted with its file so it never
  // keeps a slot; in the second case the member is asked to try again.
  private async moderate(photo: UploadedPhoto, key: string, bytes: Buffer): Promise<UploadedPhoto> {
    let outcome;
    try {
      outcome = decidePhoto(await this.moderator.review(bytes));
    } catch {
      await this.discard(photo.id, key);
      throw new ServiceUnavailableException(
        'We could not check that photo just now. Please try again shortly.',
      );
    }
    if (outcome.moderationStatus === 'rejected') {
      await this.discard(photo.id, key);
    } else {
      await this.pool.query(
        'UPDATE photos SET moderation_status = $2, ai_generated_score = $3 WHERE id = $1',
        [photo.id, outcome.moderationStatus, outcome.aiGeneratedScore],
      );
    }
    return { ...photo, moderationStatus: outcome.moderationStatus };
  }

  private async discard(id: string, key: string): Promise<void> {
    await this.pool.query('DELETE FROM photos WHERE id = $1', [id]);
    await this.storage.remove(key).catch(() => undefined);
  }

  private async add(
    userId: string,
    bytes: Buffer,
    type: PhotoImageType,
  ): Promise<{ outcome: 'full' } | { outcome: 'added'; photo: UploadedPhoto; key: string }> {
    const key = `${userId}/${randomUUID()}.${type.extension}`;
    let stored = false;
    try {
      return await withUser(this.pool, userId, async (client) => {
        // One upload at a time per member, so two at once cannot pick the same slot.
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('photos:' || $1, 0))", [
          userId,
        ]);
        const slot = await client.query<{ position: number }>(
          `SELECT s AS position FROM generate_series(1, ${MAX_PHOTOS}) s
            WHERE s NOT IN (SELECT position FROM photos WHERE user_id = $1)
            ORDER BY s LIMIT 1`,
          [userId],
        );
        const position = slot.rows[0]?.position;
        if (position === undefined) {
          return { outcome: 'full' } as const;
        }
        const url = await this.storage.put(key, bytes, type.contentType);
        stored = true;
        const { rows } = await client.query<{
          id: string;
          moderation_status: UploadedPhoto['moderationStatus'];
        }>(
          `INSERT INTO photos (user_id, url, position) VALUES ($1, $2, $3)
           RETURNING id, moderation_status`,
          [userId, url, position],
        );
        const row = rows[0] as (typeof rows)[number];
        return {
          outcome: 'added',
          photo: { id: row.id, position, moderationStatus: row.moderation_status },
          key,
        } as const;
      });
    } catch (error) {
      if (stored) {
        await this.storage.remove(key).catch(() => undefined);
      }
      throw error;
    }
  }
}
