import type { Client } from 'pg';
import { buildSeedUsers } from './seed-data.js';

// Development only: wipes the users table (and everything that hangs off it) then reseeds.
export async function seedDatabase(client: Client, count = 50): Promise<number> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed a production database.');
  }

  const users = buildSeedUsers(count);

  await client.query('BEGIN');
  try {
    await client.query('TRUNCATE users CASCADE');

    for (const user of users) {
      await client.query(
        'INSERT INTO users (id, phone_hash, dob, status) VALUES ($1, $2, $3, $4)',
        [user.id, user.phoneHash, user.dob, user.status],
      );
      // Gender and orientation stay NULL: they are special category data and T04 adds encryption.
      await client.query(
        `INSERT INTO profiles (user_id, display_name, bio, prompts, goal, location)
         VALUES ($1, $2, $3, $4, $5, ST_SetSRID(ST_MakePoint($6, $7), 4326)::geography)`,
        [
          user.id,
          user.displayName,
          user.bio,
          JSON.stringify(user.prompts),
          user.goal,
          user.location.lon,
          user.location.lat,
        ],
      );
      for (const photo of user.photos) {
        await client.query(
          `INSERT INTO photos (user_id, url, position, moderation_status, ai_generated_score)
           VALUES ($1, $2, $3, $4, $5)`,
          [user.id, photo.url, photo.position, photo.moderationStatus, photo.aiGeneratedScore],
        );
      }
      await client.query(
        `INSERT INTO preferences (user_id, age_min, age_max, distance_km, goals, dealbreakers)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          user.id,
          user.preferences.ageMin,
          user.preferences.ageMax,
          user.preferences.distanceKm,
          user.preferences.goals,
          user.preferences.dealbreakers,
        ],
      );
      if (user.verification) {
        await client.query(
          'INSERT INTO verifications (user_id, method, vendor_ref, checked_at) VALUES ($1, $2, $3, $4)',
          [
            user.id,
            user.verification.method,
            user.verification.vendorRef,
            user.verification.checkedAt,
          ],
        );
      }
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }

  return users.length;
}
