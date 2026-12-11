import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DEFAULT_PREFERENCES } from '@uk-dating-app/shared';
import pg from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { AuthHasher } from '../src/auth/auth-hasher.js';
import { SessionTokens } from '../src/auth/session-tokens.js';
import { DatabaseService } from '../src/database/database.service.js';
import { MockVerificationProvider } from '../src/verification/mock-verification-provider.js';
import { VERIFICATION_PROVIDER } from '../src/verification/verification-provider.js';
import { adminUrl, createTestDatabase, type TestDatabase } from './helpers/test-database.js';

describe.skipIf(!adminUrl)('/me/preferences against a real database', () => {
  const tokens = new SessionTokens(randomBytes(32).toString('base64'), 'test');
  const hasher = new AuthHasher(randomBytes(32).toString('base64'), 'test');
  let testDb: TestDatabase;
  let pool: pg.Pool;
  let app: INestApplication;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    pool = new pg.Pool({ connectionString: testDb.url });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthHasher)
      .useValue(hasher)
      .overrideProvider(SessionTokens)
      .useValue(tokens)
      .overrideProvider(VERIFICATION_PROVIDER)
      .useValue(new MockVerificationProvider())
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

  async function insertUser(): Promise<string> {
    const { rows } = await testDb.client.query<{ id: string }>(
      "INSERT INTO users (phone_hash, dob, status) VALUES ($1, '1995-05-05', 'pending') RETURNING id",
      [randomBytes(8).toString('hex')],
    );
    return (rows[0] as { id: string }).id;
  }

  const as = async (userId: string) => `Bearer ${await tokens.issueMember(userId)}`;
  const get = async (userId: string) =>
    request(app.getHttpServer())
      .get('/me/preferences')
      .set('Authorization', await as(userId));
  const put = async (userId: string, body: Record<string, unknown>) =>
    request(app.getHttpServer())
      .put('/me/preferences')
      .set('Authorization', await as(userId))
      .send(body);

  const mine = {
    ageMin: 28,
    ageMax: 40,
    distanceKm: 15,
    goals: ['long-term', 'not-sure'],
    dealbreakers: ['no-shared-interests', 'no-shared-availability'],
  };

  it('gives the defaults to a member who has saved nothing', async () => {
    const id = await insertUser();
    const response = await get(id);
    expect(response.status).toBe(200);
    expect(response.body).toEqual(DEFAULT_PREFERENCES);
  });

  it('saves, returns and then replaces the whole set', async () => {
    const id = await insertUser();
    const first = await put(id, mine);
    expect(first.status).toBe(200);
    expect(first.body).toEqual(mine);
    expect((await get(id)).body).toEqual(mine);

    const second = { ...mine, ageMax: 55, goals: [], dealbreakers: [] };
    expect((await put(id, second)).body).toEqual(second);
    expect((await get(id)).body).toEqual(second);
    const { rows } = await testDb.client.query('SELECT 1 FROM preferences WHERE user_id = $1', [
      id,
    ]);
    expect(rows).toHaveLength(1);
  });

  it('keeps each member to their own preferences', async () => {
    const a = await insertUser();
    const b = await insertUser();
    await put(a, mine);
    expect((await get(b)).body).toEqual(DEFAULT_PREFERENCES);
    const other = { ...mine, distanceKm: 80 };
    await put(b, other);
    expect((await get(a)).body).toEqual(mine);
    expect((await get(b)).body).toEqual(other);
  });

  it('refuses invalid sets and saves nothing', async () => {
    const id = await insertUser();
    expect((await put(id, { ...mine, ageMin: 16 })).status).toBe(400);
    expect((await put(id, { ...mine, ageMin: 50, ageMax: 30 })).status).toBe(400);
    const { rows } = await testDb.client.query('SELECT 1 FROM preferences WHERE user_id = $1', [
      id,
    ]);
    expect(rows).toHaveLength(0);
  });

  it('needs a member token', async () => {
    await request(app.getHttpServer()).get('/me/preferences').expect(401);
    await request(app.getHttpServer()).put('/me/preferences').send(mine).expect(401);
  });
});
