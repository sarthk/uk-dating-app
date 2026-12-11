import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import { AppModule } from '../src/app.module.js';
import { AuthHasher } from '../src/auth/auth-hasher.js';
import { SessionTokens } from '../src/auth/session-tokens.js';
import { EnvFieldKeyProvider } from '../src/crypto/field-encryption.js';
import { saveMeetingPreference } from '../src/database/special-category.js';
import { DatabaseService } from '../src/database/database.service.js';
import { DAILY_BATCH_QUEUE, InMemoryDailyBatchQueue } from '../src/matching/daily-batch-queue.js';
import {
  adminUrl,
  createTestDatabase,
  insertUser,
  type TestDatabase,
} from './helpers/test-database.js';

describe.skipIf(!adminUrl)('daily batch job', () => {
  const keyBase64 = randomBytes(32).toString('base64');
  let testDb: TestDatabase;
  let pool: pg.Pool;
  let app: INestApplication;
  const queue = new InMemoryDailyBatchQueue();

  beforeAll(async () => {
    process.env.FIELD_ENCRYPTION_KEY = keyBase64;
    testDb = await createTestDatabase();
    pool = new pg.Pool({ connectionString: testDb.url, max: 2 });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthHasher)
      .useValue(new AuthHasher(randomBytes(32).toString('base64'), 'test'))
      .overrideProvider(SessionTokens)
      .useValue(new SessionTokens(randomBytes(32).toString('base64'), 'test'))
      .overrideProvider(DAILY_BATCH_QUEUE)
      .useValue(queue)
      .overrideProvider(DatabaseService)
      .useValue({ pool })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
    await testDb.drop();
    delete process.env.FIELD_ENCRYPTION_KEY;
  });

  it('builds a batch for each verified member when the daily job fires', async () => {
    const keys = new EnvFieldKeyProvider(keyBase64, 'test');
    const ids: string[] = [];
    for (const [i, category, wants] of [
      [1, 'woman', 'man'],
      [2, 'man', 'woman'],
    ] as const) {
      const id = await insertUser(testDb.client, `job-${i}`);
      await testDb.client.query("UPDATE users SET status = 'verified' WHERE id = $1", [id]);
      await testDb.client.query(
        `INSERT INTO profiles (user_id, display_name, goal, interests, location)
         VALUES ($1, 'Member', 'long-term', ARRAY['walking'], ST_SetSRID(ST_MakePoint(-1.55, 53.8), 4326)::geography)`,
        [id],
      );
      await saveMeetingPreference(testDb.client, keys, id, {
        category,
        wantToMeet: [wants],
      });
      ids.push(id);
    }

    await queue.fire(new Date('2026-12-11T04:00:00Z'));

    const { rows } = await testDb.client.query<{ user_id: string; batch_date: string }>(
      "SELECT user_id, batch_date::text FROM daily_batches WHERE batch_date = '2026-12-11'",
    );
    expect(rows.map((row) => row.user_id).sort()).toEqual([...ids].sort());
  });
});
