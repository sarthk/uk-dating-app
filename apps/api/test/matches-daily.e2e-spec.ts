import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { AuthHasher } from '../src/auth/auth-hasher.js';
import { SessionTokens } from '../src/auth/session-tokens.js';
import { DatabaseService } from '../src/database/database.service.js';
import { ukBatchDate } from '../src/matching/daily-batch-queue.js';
import {
  adminUrl,
  createTestDatabase,
  insertUser,
  type TestDatabase,
} from './helpers/test-database.js';

describe.skipIf(!adminUrl)('GET /matches/daily against a real database', () => {
  const tokens = new SessionTokens(randomBytes(32).toString('base64'), 'test');
  let testDb: TestDatabase;
  let pool: pg.Pool;
  let app: INestApplication;
  const today = ukBatchDate(new Date());

  beforeAll(async () => {
    testDb = await createTestDatabase();
    pool = new pg.Pool({ connectionString: testDb.url, max: 3 });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthHasher)
      .useValue(new AuthHasher(randomBytes(32).toString('base64'), 'test'))
      .overrideProvider(SessionTokens)
      .useValue(tokens)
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
  });

  beforeEach(async () => {
    await testDb.client.query('TRUNCATE users CASCADE');
  });

  async function member(hash: string, name: string, status = 'verified'): Promise<string> {
    const id = await insertUser(testDb.client, hash);
    await testDb.client.query('UPDATE users SET status = $2 WHERE id = $1', [id, status]);
    await testDb.client.query(
      `INSERT INTO profiles (user_id, display_name, bio, goal, interests)
       VALUES ($1, $2, 'Likes hills', 'long-term', ARRAY['walking'])`,
      [id, name],
    );
    return id;
  }

  async function batch(userId: string, picks: [string, string][], date = today): Promise<void> {
    await testDb.client.query(
      'INSERT INTO daily_batches (user_id, batch_date, candidate_ids, reasons) VALUES ($1, $2, $3, $4)',
      [userId, date, picks.map(([id]) => id), JSON.stringify(Object.fromEntries(picks))],
    );
  }

  const get = async (userId: string) =>
    request(app.getHttpServer())
      .get('/matches/daily')
      .set('Authorization', `Bearer ${await tokens.issueMember(userId)}`);

  it('needs a signed-in member', async () => {
    const response = await request(app.getHttpServer()).get('/matches/daily');
    expect(response.status).toBe(401);
  });

  it("returns today's picks in order, each with its reason and approved photos only", async () => {
    const me = await member('m', 'Me');
    const a = await member('a', 'Alex');
    const b = await member('b', 'Bea');
    await testDb.client.query(
      `INSERT INTO photos (user_id, url, position, moderation_status) VALUES
       ($1, 'https://img.test/a2.jpg', 2, 'approved'),
       ($1, 'https://img.test/a1.jpg', 1, 'approved'),
       ($1, 'https://img.test/a3.jpg', 3, 'pending')`,
      [a],
    );
    await batch(me, [
      [b, 'You both like walking.'],
      [a, 'Both free on Saturday mornings.'],
    ]);

    const response = await get(me);

    expect(response.status).toBe(200);
    expect(response.body.date).toBe(today);
    expect(response.body.matches).toEqual([
      {
        id: b,
        displayName: 'Bea',
        age: expect.any(Number),
        bio: 'Likes hills',
        goal: 'long-term',
        interests: ['walking'],
        photos: [],
        reason: 'You both like walking.',
      },
      {
        id: a,
        displayName: 'Alex',
        age: expect.any(Number),
        bio: 'Likes hills',
        goal: 'long-term',
        interests: ['walking'],
        photos: ['https://img.test/a1.jpg', 'https://img.test/a2.jpg'],
        reason: 'Both free on Saturday mornings.',
      },
    ]);
  });

  it("shows each pick's age, worked out in UK time, and never their date of birth", async () => {
    const me = await member('m', 'Me');
    const a = await member('a', 'Alex');
    await testDb.client.query(
      "UPDATE users SET dob = (now() AT TIME ZONE 'Europe/London')::date - interval '30 years' WHERE id = $1",
      [a],
    );
    await batch(me, [[a, 'One.']]);

    const response = await get(me);

    expect(response.body.matches[0].age).toBe(30);
    expect(JSON.stringify(response.body)).not.toContain('dob');
  });

  it('drops a pick who is no longer verified', async () => {
    const me = await member('m', 'Me');
    const a = await member('a', 'Alex');
    const b = await member('b', 'Bea');
    await batch(me, [
      [a, 'One.'],
      [b, 'Two.'],
    ]);
    await testDb.client.query("UPDATE users SET status = 'suspended' WHERE id = $1", [a]);

    const response = await get(me);

    expect(response.body.matches.map((m: { id: string }) => m.id)).toEqual([b]);
  });

  it('gives an empty list when there is no batch today, and never shows an old one', async () => {
    const me = await member('m', 'Me');
    const a = await member('a', 'Alex');
    await batch(me, [[a, 'Old.']], '2020-01-01');

    const response = await get(me);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ date: today, matches: [] });
  });

  it("never returns another member's batch", async () => {
    const me = await member('m', 'Me');
    const other = await member('o', 'Other');
    const a = await member('a', 'Alex');
    await batch(other, [[a, 'Theirs.']]);

    const response = await get(me);

    expect(response.body.matches).toEqual([]);
  });

  it('shows nothing to a member who is not verified', async () => {
    const me = await member('m', 'Me', 'pending');
    const a = await member('a', 'Alex');
    await batch(me, [[a, 'Hidden.']]);

    const response = await get(me);

    expect(response.body.matches).toEqual([]);
  });
});
