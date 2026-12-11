import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CONSENT_WORDING_VERSION } from '@uk-dating-app/shared';
import pg from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { AuthHasher } from '../src/auth/auth-hasher.js';
import { SessionTokens } from '../src/auth/session-tokens.js';
import { DatabaseService } from '../src/database/database.service.js';
import { MockVerificationProvider } from '../src/verification/mock-verification-provider.js';
import { VERIFICATION_PROVIDER } from '../src/verification/verification-provider.js';
import { MAX_SESSIONS_PER_HOUR } from '../src/verification/verification.service.js';
import { adminUrl, createTestDatabase, type TestDatabase } from './helpers/test-database.js';

describe.skipIf(!adminUrl)('POST /verification/session against a real database', () => {
  const tokens = new SessionTokens(randomBytes(32).toString('base64'), 'test');
  const hasher = new AuthHasher(randomBytes(32).toString('base64'), 'test');
  const vendor = new MockVerificationProvider();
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
      .useValue(vendor)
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
    vendor.failNext(false);
    await testDb.client.query('TRUNCATE users CASCADE');
  });

  // Members have agreed to a face check unless a test says otherwise.
  async function insertUser(status = 'pending', consented = true): Promise<string> {
    const { rows } = await testDb.client.query<{ id: string }>(
      "INSERT INTO users (phone_hash, dob, status) VALUES ($1, '1995-05-05', $2) RETURNING id",
      [randomBytes(8).toString('hex'), status],
    );
    const id = (rows[0] as { id: string }).id;
    if (consented) {
      await testDb.client.query(
        "INSERT INTO member_consents (user_id, kind, wording_version) VALUES ($1, 'face_check', $2)",
        [id, CONSENT_WORDING_VERSION],
      );
    }
    return id;
  }

  const start = async (userId: string) =>
    request(app.getHttpServer())
      .post('/verification/session')
      .set('Authorization', `Bearer ${await tokens.issueMember(userId)}`);

  const countRows = async (userId: string): Promise<number> => {
    const { rows } = await testDb.client.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM verifications WHERE user_id = $1',
      [userId],
    );
    return (rows[0] as { n: number }).n;
  };

  it('starts a face check and records a pending row with no result', async () => {
    const id = await insertUser();
    const response = await start(id);
    expect(response.status).toBe(201);
    expect(response.body.sessionUrl).toContain('face-check.mock.invalid');
    expect(response.body.expiresInSeconds).toBe(900);

    const { rows } = await testDb.client.query(
      'SELECT method, vendor_ref, result_encrypted, checked_at FROM verifications WHERE user_id = $1',
      [id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      method: 'face_check',
      result_encrypted: null,
      checked_at: null,
    });
    expect(rows[0].vendor_ref).toMatch(/^mock-/);
  });

  it('does not change the member status: only a passed check can do that', async () => {
    const id = await insertUser();
    await start(id);
    const { rows } = await testDb.client.query('SELECT status FROM users WHERE id = $1', [id]);
    expect(rows[0]).toEqual({ status: 'pending' });
  });

  it('answers 403 and starts nothing without a recorded face-check consent', async () => {
    const id = await insertUser('pending', false);
    const response = await start(id);
    expect(response.status).toBe(403);
    expect(await countRows(id)).toBe(0);
  });

  it('answers 403 once the consent is withdrawn, or was given under older wording', async () => {
    const withdrawn = await insertUser();
    await testDb.client.query(
      'UPDATE member_consents SET withdrawn_at = now() WHERE user_id = $1',
      [withdrawn],
    );
    expect((await start(withdrawn)).status).toBe(403);

    const stale = await insertUser();
    await testDb.client.query(
      "UPDATE member_consents SET wording_version = 'old' WHERE user_id = $1",
      [stale],
    );
    expect((await start(stale)).status).toBe(403);
    expect(await countRows(withdrawn)).toBe(0);
    expect(await countRows(stale)).toBe(0);
  });

  it("does not accept someone else's consent", async () => {
    const consented = await insertUser();
    const other = await insertUser('pending', false);
    expect((await start(other)).status).toBe(403);
    expect((await start(consented)).status).toBe(201);
  });

  it('answers 401 without a token and 403 with a sign-up token', async () => {
    await request(app.getHttpServer()).post('/verification/session').expect(401);
    await request(app.getHttpServer())
      .post('/verification/session')
      .set('Authorization', `Bearer ${await tokens.issueSignup('some-hash')}`)
      .expect(403);
  });

  it('refuses a suspended member', async () => {
    const id = await insertUser('suspended');
    expect((await start(id)).status).toBe(403);
    expect(await countRows(id)).toBe(0);
  });

  it('answers 409 for a member who is already verified, with no new row', async () => {
    const id = await insertUser('verified');
    expect((await start(id)).status).toBe(409);
    expect(await countRows(id)).toBe(0);
  });

  it('only ever records a session against the caller, whatever the body says', async () => {
    const me = await insertUser();
    const other = await insertUser();
    await start(me).then((r) => expect(r.status).toBe(201));
    const response = await request(app.getHttpServer())
      .post('/verification/session')
      .set('Authorization', `Bearer ${await tokens.issueMember(me)}`)
      .send({ userId: other });
    expect(response.status).toBe(201);
    expect(await countRows(other)).toBe(0);
    expect(await countRows(me)).toBe(2);
  });

  it('caps sessions per member per hour with 429 and Retry-After', async () => {
    const id = await insertUser();
    for (let i = 0; i < MAX_SESSIONS_PER_HOUR; i += 1) {
      expect((await start(id)).status).toBe(201);
    }
    const blocked = await start(id);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(await countRows(id)).toBe(MAX_SESSIONS_PER_HOUR);

    // Another member is not affected.
    expect((await start(await insertUser())).status).toBe(201);
  });

  it('lets a member start again once old sessions are over an hour old', async () => {
    const id = await insertUser();
    for (let i = 0; i < MAX_SESSIONS_PER_HOUR; i += 1) await start(id);
    await testDb.client.query(
      "UPDATE verifications SET created_at = now() - interval '61 minutes' WHERE user_id = $1",
      [id],
    );
    expect((await start(id)).status).toBe(201);
  });

  it('answers 503 with a fixed message and stores nothing when the vendor is down', async () => {
    const id = await insertUser();
    vendor.failNext(true);
    const response = await start(id);
    expect(response.status).toBe(503);
    expect(JSON.stringify(response.body)).not.toContain('Mock vendor');
    expect(await countRows(id)).toBe(0);
  });
});
