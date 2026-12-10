import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { AGE_ASSURANCE_PROVIDER } from '../src/auth/age-assurance/age-assurance-provider.js';
import { MockAgeAssuranceProvider } from '../src/auth/age-assurance/mock-age-assurance-provider.js';
import { AuthHasher } from '../src/auth/auth-hasher.js';
import { SessionTokens } from '../src/auth/session-tokens.js';
import { MockSmsProvider } from '../src/auth/sms/mock-sms-provider.js';
import { SMS_PROVIDER } from '../src/auth/sms/sms-provider.js';
import { DatabaseService } from '../src/database/database.service.js';
import { adminUrl, createTestDatabase, type TestDatabase } from './helpers/test-database.js';

const yearsAgo = (years: number, daysOffset = 0): string => {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  date.setUTCDate(date.getUTCDate() + daysOffset);
  return date.toISOString().slice(0, 10);
};

describe.skipIf(!adminUrl)('POST /auth/signup against a real database', () => {
  const hasher = new AuthHasher(randomBytes(32).toString('base64'), 'test');
  const tokens = new SessionTokens(randomBytes(32).toString('base64'), 'test');
  const sms = new MockSmsProvider();
  const ageAssurance = new MockAgeAssuranceProvider();
  const phone = '+447700900123';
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
      .overrideProvider(SMS_PROVIDER)
      .useValue(sms)
      .overrideProvider(AGE_ASSURANCE_PROVIDER)
      .useValue(ageAssurance)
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
    sms.clear();
    ageAssurance.respondWith(undefined);
    await testDb.client.query(
      'TRUNCATE otp_challenges, otp_request_limits, under_age_lockouts, users CASCADE',
    );
  });

  // Runs the real sign-in steps and returns the sign-up token for a brand-new number.
  async function signupToken(): Promise<string> {
    await request(app.getHttpServer())
      .post('/auth/otp')
      .send({ phone: '07700 900123' })
      .expect(202);
    const code = /\b(\d{6})\b/.exec(sms.lastTo(phone)?.body ?? '')?.[1] as string;
    const response = await request(app.getHttpServer())
      .post('/auth/verify')
      .send({ phone: '07700 900123', code })
      .expect(200);
    expect(response.body.outcome).toBe('signup');
    return response.body.token as string;
  }

  const signUp = (token: string, dateOfBirth: string) =>
    request(app.getHttpServer())
      .post('/auth/signup')
      .set('Authorization', `Bearer ${token}`)
      .send({ dateOfBirth });

  const countUsers = async (): Promise<number> =>
    (await testDb.client.query('SELECT count(*)::int AS n FROM users')).rows[0].n;

  it('creates a pending member row for an adult and returns a member token', async () => {
    const token = await signupToken();

    const response = await signUp(token, yearsAgo(30)).expect(201);

    const { rows } = await testDb.client.query(
      'SELECT id, phone_hash, dob::text AS dob, status FROM users',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].phone_hash).toBe(hasher.phoneHash(phone));
    expect(rows[0].dob).toBe(yearsAgo(30));
    expect(rows[0].status).toBe('pending');
    expect(await tokens.verify(response.body.token)).toEqual({
      scope: 'member',
      userId: rows[0].id,
    });
  });

  it('refuses someone just under 18 and stores nothing', async () => {
    const token = await signupToken();

    const response = await signUp(token, yearsAgo(18, 2)).expect(403);

    expect(response.body.token).toBeUndefined();
    expect(await countUsers()).toBe(0);
  });

  it('locks the number out after an under-18 date, so another date straight away fails (#23)', async () => {
    const token = await signupToken();
    await signUp(token, yearsAgo(16)).expect(403);

    const retry = await signUp(token, yearsAgo(30)).expect(403);

    expect(retry.body.token).toBeUndefined();
    expect(await countUsers()).toBe(0);
    const { rows } = await testDb.client.query(
      "SELECT phone_hash, locked_until > now() + interval '29 days' AS long_lock FROM under_age_lockouts",
    );
    expect(rows).toEqual([{ phone_hash: hasher.phoneHash(phone), long_lock: true }]);
  });

  it('keeps no date of birth in the lockout table', async () => {
    const token = await signupToken();
    await signUp(token, yearsAgo(16)).expect(403);

    const { rows } = await testDb.client.query(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'under_age_lockouts'",
    );
    expect(rows.map((r) => r.column_name).sort()).toEqual(['locked_until', 'phone_hash']);
  });

  it('lets the number sign up again once the lockout has ended, and clears the marker', async () => {
    const token = await signupToken();
    await signUp(token, yearsAgo(16)).expect(403);
    await testDb.client.query(
      "UPDATE under_age_lockouts SET locked_until = now() - interval '1 second'",
    );

    await signUp(token, yearsAgo(30)).expect(201);

    const { rows } = await testDb.client.query('SELECT 1 FROM under_age_lockouts');
    expect(rows).toHaveLength(0);
  });

  it('does not lock the number out when the age simply cannot be confirmed', async () => {
    ageAssurance.respondWith('unconfirmed');
    const token = await signupToken();
    await signUp(token, yearsAgo(30)).expect(403);
    ageAssurance.respondWith(undefined);

    await signUp(token, yearsAgo(30)).expect(201);
  });

  it('refuses a child even if the age provider wrongly says adult', async () => {
    ageAssurance.respondWith('adult');
    const token = await signupToken();

    await signUp(token, yearsAgo(12)).expect(403);

    expect(await countUsers()).toBe(0);
  });

  it('refuses when the age cannot be confirmed and stores nothing', async () => {
    ageAssurance.respondWith('unconfirmed');
    const token = await signupToken();

    await signUp(token, yearsAgo(30)).expect(403);

    expect(await countUsers()).toBe(0);
  });

  it('rejects impossible dates with 400 and stores nothing', async () => {
    const token = await signupToken();

    await signUp(token, '2000-02-30').expect(400);
    await signUp(token, '2999-01-01').expect(400);

    expect(await countUsers()).toBe(0);
  });

  it('refuses a second sign-up for the same number with 409 and keeps the first row', async () => {
    const token = await signupToken();
    await signUp(token, yearsAgo(30)).expect(201);

    await signUp(token, yearsAgo(40)).expect(409);

    const { rows } = await testDb.client.query('SELECT dob::text AS dob FROM users');
    expect(rows).toEqual([{ dob: yearsAgo(30) }]);
  });

  it('allows only one account when the same token is used twice at once', async () => {
    const token = await signupToken();

    const results = await Promise.all([signUp(token, yearsAgo(30)), signUp(token, yearsAgo(30))]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await countUsers()).toBe(1);
  });

  it('needs a sign-up token: none or a member token is refused', async () => {
    await request(app.getHttpServer())
      .post('/auth/signup')
      .send({ dateOfBirth: yearsAgo(30) })
      .expect(401);
    await signUp(
      await tokens.issueMember('00000000-0000-4000-8000-000000000001'),
      yearsAgo(30),
    ).expect(403);
    expect(await countUsers()).toBe(0);
  });

  it('sign-in after sign-up gives a member token for the new account', async () => {
    const token = await signupToken();
    await signUp(token, yearsAgo(30)).expect(201);
    sms.clear();
    await testDb.client.query('TRUNCATE otp_challenges, otp_request_limits');

    await request(app.getHttpServer())
      .post('/auth/otp')
      .send({ phone: '07700 900123' })
      .expect(202);
    const code = /\b(\d{6})\b/.exec(sms.lastTo(phone)?.body ?? '')?.[1] as string;
    const response = await request(app.getHttpServer())
      .post('/auth/verify')
      .send({ phone: '07700 900123', code })
      .expect(200);

    expect(response.body.outcome).toBe('member');
  });
});
