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
import { VendorSecret } from '../src/verification/vendor-secret.js';
import { adminUrl, createTestDatabase, type TestDatabase } from './helpers/test-database.js';

describe.skipIf(!adminUrl)('POST /verification/result against a real database', () => {
  const secretText = randomBytes(32).toString('base64');
  let testDb: TestDatabase;
  let pool: pg.Pool;
  let app: INestApplication;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    pool = new pg.Pool({ connectionString: testDb.url });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthHasher)
      .useValue(new AuthHasher(randomBytes(32).toString('base64'), 'test'))
      .overrideProvider(SessionTokens)
      .useValue(new SessionTokens(randomBytes(32).toString('base64'), 'test'))
      .overrideProvider(VendorSecret)
      .useValue(new VendorSecret(secretText, 'test'))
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

  async function pendingCheck(): Promise<{ userId: string; checkId: string }> {
    const { rows } = await testDb.client.query<{ id: string }>(
      "INSERT INTO users (phone_hash, dob, status) VALUES ($1, '1995-05-05', 'pending') RETURNING id",
      [randomBytes(8).toString('hex')],
    );
    const userId = (rows[0] as { id: string }).id;
    const check = await testDb.client.query<{ id: string }>(
      "INSERT INTO verifications (user_id, method, vendor_ref) VALUES ($1, 'face_check', 'mock-1') RETURNING id",
      [userId],
    );
    return { userId, checkId: (check.rows[0] as { id: string }).id };
  }

  const statusOf = async (userId: string): Promise<string> => {
    const { rows } = await testDb.client.query<{ status: string }>(
      'SELECT status FROM users WHERE id = $1',
      [userId],
    );
    return (rows[0] as { status: string }).status;
  };

  const post = (body: unknown, secret?: string) => {
    const call = request(app.getHttpServer()).post('/verification/result');
    return (secret === undefined ? call : call.set('x-verification-secret', secret)).send(
      body as object,
    );
  };

  it('verifies the member when the vendor reports a pass with the right secret', async () => {
    const { userId, checkId } = await pendingCheck();
    await post({ reference: checkId, outcome: 'passed' }, secretText).expect(204);
    expect(await statusOf(userId)).toBe('verified');
  });

  it('queues a review and leaves the member pending on a fail', async () => {
    const { userId, checkId } = await pendingCheck();
    await post({ reference: checkId, outcome: 'failed' }, secretText).expect(204);
    expect(await statusOf(userId)).toBe('pending');
    const { rows } = await testDb.client.query(
      'SELECT 1 FROM verification_reviews WHERE user_id = $1',
      [userId],
    );
    expect(rows).toHaveLength(1);
  });

  it('refuses a missing or wrong secret and changes nothing', async () => {
    const { userId, checkId } = await pendingCheck();
    const body = { reference: checkId, outcome: 'passed' };
    await post(body).expect(401);
    await post(body, randomBytes(32).toString('base64')).expect(401);
    expect(await statusOf(userId)).toBe('pending');
  });

  it('refuses a member token in place of the vendor secret', async () => {
    const { userId, checkId } = await pendingCheck();
    await request(app.getHttpServer())
      .post('/verification/result')
      .set('Authorization', 'Bearer anything')
      .send({ reference: checkId, outcome: 'passed' })
      .expect(401);
    expect(await statusOf(userId)).toBe('pending');
  });

  it('checks the secret before the body, so a bad caller cannot probe the format', async () => {
    const response = await post({ nonsense: true }).expect(401);
    expect(JSON.stringify(response.body)).not.toMatch(/reference|outcome/);
  });

  it('rejects a malformed body from the vendor with 400', async () => {
    await post({ reference: 'not-an-id', outcome: 'passed' }, secretText).expect(400);
    await post({ reference: randomBytes(1).toString('hex'), outcome: 'maybe' }, secretText).expect(
      400,
    );
  });

  it('answers 204 for an unknown reference and for a repeat, and a repeat cannot flip the answer', async () => {
    const { userId, checkId } = await pendingCheck();
    await post(
      { reference: '3f2b8c1e-5d4a-4b7e-9a60-1c2d3e4f5a6b', outcome: 'passed' },
      secretText,
    ).expect(204);
    await post({ reference: checkId, outcome: 'failed' }, secretText).expect(204);
    await post({ reference: checkId, outcome: 'passed' }, secretText).expect(204);
    expect(await statusOf(userId)).toBe('pending');
  });
  it('ignores a result for a session far past its lifetime and leaves the member and review queue unchanged', async () => {
    const { userId, checkId } = await pendingCheck();
    await testDb.client.query(
      "UPDATE verifications SET created_at = now() - interval '3 days' WHERE id = $1",
      [checkId],
    );
    await post({ reference: checkId, outcome: 'passed' }, secretText).expect(204);
    await post({ reference: checkId, outcome: 'failed' }, secretText).expect(204);
    expect(await statusOf(userId)).toBe('pending');
    const stored = await testDb.client.query(
      'SELECT result_encrypted FROM verifications WHERE id = $1',
      [checkId],
    );
    expect((stored.rows[0] as { result_encrypted: unknown }).result_encrypted).toBeNull();
    const reviews = await testDb.client.query(
      'SELECT 1 FROM verification_reviews WHERE user_id = $1',
      [userId],
    );
    expect(reviews.rows).toHaveLength(0);
  });

  it('still accepts a slightly late result inside the grace period', async () => {
    const { userId, checkId } = await pendingCheck();
    await testDb.client.query(
      "UPDATE verifications SET created_at = now() - interval '20 minutes' WHERE id = $1",
      [checkId],
    );
    await post({ reference: checkId, outcome: 'passed' }, secretText).expect(204);
    expect(await statusOf(userId)).toBe('verified');
  });

  it('accepts an under_age outcome from the vendor and suspends the member', async () => {
    const { userId, checkId } = await pendingCheck();
    await post({ reference: checkId, outcome: 'under_age' }, secretText).expect(204);
    expect(await statusOf(userId)).toBe('suspended');
  });
});
