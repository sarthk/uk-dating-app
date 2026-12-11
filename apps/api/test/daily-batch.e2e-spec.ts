import { randomBytes } from 'node:crypto';
import type { MeetingCategory } from '@uk-dating-app/shared';
import { EnvFieldKeyProvider } from '../src/crypto/field-encryption.js';
import { saveMeetingPreference } from '../src/database/special-category.js';
import { DailyBatchService } from '../src/matching/daily-batch.service.js';
import pg from 'pg';
import {
  adminUrl,
  createTestDatabase,
  insertUser,
  type TestDatabase,
} from './helpers/test-database.js';

const DAY = '2026-12-11';

describe.skipIf(!adminUrl)('daily batch builder', () => {
  const provider = new EnvFieldKeyProvider(randomBytes(32).toString('base64'), 'test');
  let testDb: TestDatabase;
  let pool: pg.Pool;
  let service: DailyBatchService;
  let counter = 0;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    pool = new pg.Pool({ connectionString: testDb.url, max: 2 });
    service = new DailyBatchService(pool, provider);
  });

  afterAll(async () => {
    await pool.end();
    await testDb.drop();
  });

  // A verified Leeds member who is a woman wanting to meet men, unless told otherwise.
  async function addMember(
    options: {
      status?: string;
      category?: MeetingCategory;
      wantToMeet?: MeetingCategory[];
      interests?: string[];
      location?: boolean;
    } = {},
  ): Promise<string> {
    const id = await insertUser(testDb.client, `batch-${(counter += 1)}`);
    await testDb.client.query('UPDATE users SET status = $2 WHERE id = $1', [
      id,
      options.status ?? 'verified',
    ]);
    await testDb.client.query(
      `INSERT INTO profiles (user_id, display_name, goal, interests, location)
       VALUES ($1, 'Member', 'long-term', $2,
               CASE WHEN $3 THEN ST_SetSRID(ST_MakePoint(-1.55, 53.8), 4326)::geography END)`,
      [id, options.interests ?? ['walking'], options.location ?? true],
    );
    await saveMeetingPreference(testDb.client, provider, id, {
      category: options.category ?? 'woman',
      wantToMeet: options.wantToMeet ?? ['man'],
    });
    return id;
  }

  const batchOf = async (userId: string) =>
    (
      await testDb.client.query<{ candidate_ids: string[]; reasons: Record<string, string> }>(
        'SELECT candidate_ids, reasons FROM daily_batches WHERE user_id = $1 AND batch_date = $2',
        [userId, DAY],
      )
    ).rows[0];

  it('stores a batch with a reason for each candidate, both ways round', async () => {
    const woman = await addMember();
    const man = await addMember({ category: 'man', wantToMeet: ['woman'] });

    await service.buildAll(DAY);

    const womanBatch = await batchOf(woman);
    expect(womanBatch?.candidate_ids).toEqual([man]);
    expect(womanBatch?.reasons[man]).toContain('You both like walking.');
    expect((await batchOf(man))?.candidate_ids).toEqual([woman]);
  });

  it('leaves out pending and suspended members, and members who have not set who they want to meet', async () => {
    const woman = await addMember();
    const man = await addMember({ category: 'man', wantToMeet: ['woman'] });
    const pending = await addMember({ category: 'man', wantToMeet: ['woman'], status: 'pending' });
    const suspended = await addMember({
      category: 'man',
      wantToMeet: ['woman'],
      status: 'suspended',
    });
    const noPreference = await addMember({ category: 'man', wantToMeet: ['woman'] });
    await testDb.client.query(
      'UPDATE profile_private SET match_category_encrypted = NULL, want_to_meet_encrypted = NULL WHERE user_id = $1',
      [noPreference],
    );
    await testDb.client.query('DELETE FROM daily_batches');

    await service.buildAll(DAY);

    const picked = (await batchOf(woman))?.candidate_ids ?? [];
    expect(picked).toContain(man);
    expect(picked).not.toContain(noPreference);
    expect(picked).not.toContain(pending);
    expect(picked).not.toContain(suspended);
    const { rows } = await testDb.client.query<{ user_id: string }>(
      `SELECT d.user_id FROM daily_batches d JOIN users u ON u.id = d.user_id WHERE u.status <> 'verified'`,
    );
    expect(rows).toEqual([]);
    expect(await batchOf(noPreference)).toBeUndefined();
  });

  it('never stores a batch for a member with nobody to show, so a later run can fill it', async () => {
    const lonely = await addMember({ wantToMeet: ['non-binary'] });
    await testDb.client.query('DELETE FROM daily_batches');

    await service.buildAll(DAY);

    expect(await batchOf(lonely)).toBeUndefined();
  });

  it('is safe to run twice: the first batch of the day stands', async () => {
    const woman = await addMember();
    await addMember({ category: 'man', wantToMeet: ['woman'] });
    await testDb.client.query('DELETE FROM daily_batches');

    const first = await service.buildAll(DAY);
    const before = await batchOf(woman);
    await addMember({ category: 'man', wantToMeet: ['woman'] });
    const second = await service.buildAll(DAY);

    expect(first).toBeGreaterThan(0);
    expect(second).toBeGreaterThan(0); // the new member only; existing batches are untouched
    expect(await batchOf(woman)).toEqual(before);
  });

  it('keeps a batch to 10 and never puts orientation data in a reason', async () => {
    const woman = await addMember();
    for (let i = 0; i < 12; i += 1) {
      await addMember({ category: 'man', wantToMeet: ['woman'] });
    }
    await testDb.client.query('DELETE FROM daily_batches');

    await service.buildAll(DAY);

    const batch = await batchOf(woman);
    expect(batch?.candidate_ids).toHaveLength(10);
    const text = JSON.stringify(batch?.reasons).toLowerCase();
    for (const word of ['woman', 'man ', 'orientation', 'gender', 'non-binary']) {
      expect(text).not.toContain(word);
    }
  });
});
