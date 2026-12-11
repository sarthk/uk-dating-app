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
import {
  adminUrl,
  createTestDatabase,
  insertUser,
  type TestDatabase,
} from './helpers/test-database.js';

describe.skipIf(!adminUrl)('POST /likes against a real database', () => {
  const tokens = new SessionTokens(randomBytes(32).toString('base64'), 'test');
  let testDb: TestDatabase;
  let pool: pg.Pool;
  let app: INestApplication;

  beforeAll(async () => {
    process.env.LIKES_DAILY_CAP = '3';
    testDb = await createTestDatabase();
    pool = new pg.Pool({ connectionString: testDb.url, max: 5 });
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
    delete process.env.LIKES_DAILY_CAP;
    await app.close();
    await pool.end();
    await testDb.drop();
  });

  beforeEach(async () => {
    await testDb.client.query('TRUNCATE users CASCADE');
  });

  async function member(hash: string, status = 'verified'): Promise<string> {
    const id = await insertUser(testDb.client, hash);
    await testDb.client.query('UPDATE users SET status = $2 WHERE id = $1', [id, status]);
    return id;
  }

  const send = async (from: string, body: unknown) =>
    request(app.getHttpServer())
      .post('/likes')
      .set('Authorization', `Bearer ${await tokens.issueMember(from)}`)
      .send(body as object);

  const likeRows = async () =>
    (await testDb.client.query('SELECT from_id, to_id, comment FROM likes ORDER BY created_at'))
      .rows;

  it('needs a signed-in member', async () => {
    const response = await request(app.getHttpServer()).post('/likes').send({});
    expect(response.status).toBe(401);
  });

  it('saves a like with its comment and says how many are left', async () => {
    const me = await member('me');
    const her = await member('her');
    const response = await send(me, { memberId: her, comment: 'Love the hills photo.' });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ remainingToday: 2 });
    expect(await likeRows()).toEqual([
      { from_id: me, to_id: her, comment: 'Love the hills photo.' },
    ]);
  });

  it('refuses bad input without saving anything', async () => {
    const me = await member('me');
    const her = await member('her');
    for (const body of [
      {},
      { memberId: 'nope' },
      { memberId: her, comment: '' },
      { memberId: her, comment: 'x'.repeat(301) },
      { memberId: her, fromId: me },
    ]) {
      expect((await send(me, body)).status).toBe(400);
    }
    expect(await likeRows()).toEqual([]);
  });

  it('gives the same answer for yourself, a stranger, a pending and a suspended member', async () => {
    const me = await member('me');
    const pending = await member('pending', 'pending');
    const suspended = await member('suspended', 'suspended');
    for (const memberId of [me, pending, suspended, '3f2b8f0e-6a52-4c1e-9d1c-7a3f1f0f2b11']) {
      const response = await send(me, { memberId });
      expect(response.status).toBe(404);
      expect(response.body.message).toBe('That member is not available.');
    }
    expect(await likeRows()).toEqual([]);
  });

  it('refuses a like from a member who is not verified or is suspended', async () => {
    const her = await member('her');
    for (const status of ['pending', 'suspended']) {
      const me = await member(`me-${status}`, status);
      const response = await send(me, { memberId: her });
      expect({ status, code: response.status }).toEqual({
        status,
        code: status === 'pending' ? 404 : 403,
      });
    }
    expect(await likeRows()).toEqual([]);
  });

  it('treats a second like for the same member as no change and keeps the first comment', async () => {
    const me = await member('me');
    const her = await member('her');
    await send(me, { memberId: her, comment: 'First.' });
    const again = await send(me, { memberId: her, comment: 'Second.' });
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ remainingToday: 2 });
    expect(await likeRows()).toEqual([{ from_id: me, to_id: her, comment: 'First.' }]);
  });

  it('stops at the daily cap, and the cap holds when likes arrive together', async () => {
    const me = await member('me');
    const others = await Promise.all([1, 2, 3, 4, 5].map((n) => member(`o${n}`)));
    const results = await Promise.all(others.map((memberId) => send(me, { memberId })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 200, 429, 429]);
    expect((await likeRows()).length).toBe(3);
    const refused = results.find((r) => r.status === 429);
    expect(refused?.body.message).toContain('3 likes for today');
  });

  it("counts only today's likes, by UK day", async () => {
    const me = await member('me');
    const others = await Promise.all([1, 2, 3, 4].map((n) => member(`o${n}`)));
    for (const memberId of others.slice(0, 3)) {
      await testDb.client.query(
        "INSERT INTO likes (from_id, to_id, created_at) VALUES ($1, $2, now() - interval '2 days')",
        [me, memberId],
      );
    }
    const response = await send(me, { memberId: others[3] });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ remainingToday: 2 });
  });
});
