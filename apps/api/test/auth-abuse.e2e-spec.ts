import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { AuthHasher } from '../src/auth/auth-hasher.js';
import { OTP_MAX_ATTEMPTS, OTP_REQUEST_LIMIT } from '../src/auth/otp.service.js';
import { SessionTokens } from '../src/auth/session-tokens.js';
import { MockSmsProvider } from '../src/auth/sms/mock-sms-provider.js';
import { SMS_PROVIDER } from '../src/auth/sms/sms-provider.js';
import { CLIENT_RATE_LIMITER } from '../src/common/rate-limit/client-rate-limit.guard.js';
import { FixedWindowLimiter } from '../src/common/rate-limit/fixed-window-limiter.js';
import { DatabaseService } from '../src/database/database.service.js';
import {
  adminUrl,
  createTestDatabase,
  insertUser,
  type TestDatabase,
} from './helpers/test-database.js';

const MEMBER_PHONE = '+447700900124';
const STRANGER_PHONE = '+447700900125';
const ATTACKED = '07700 900123';
const ATTACKED_E164 = '+447700900123';

// Abuse cases for the sign-in routes: what an attacker can get out of them in total.
describe.skipIf(!adminUrl)('sign-in abuse cases against a real database', () => {
  const hasher = new AuthHasher(randomBytes(32).toString('base64'), 'test');
  const sms = new MockSmsProvider();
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
      .useValue(new SessionTokens(randomBytes(32).toString('base64'), 'test'))
      .overrideProvider(SMS_PROVIDER)
      .useValue(sms)
      .overrideProvider(DatabaseService)
      .useValue({ pool })
      // The per-address limit has its own tests; here only the per-number limits are under test.
      .overrideProvider(CLIENT_RATE_LIMITER)
      .useValue(new FixedWindowLimiter(100_000, 600_000))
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
    await testDb.client.query('TRUNCATE otp_challenges, otp_request_limits, users CASCADE');
  });

  const requestCode = (phone: string) =>
    request(app.getHttpServer()).post('/auth/otp').send({ phone });
  const verify = (phone: string, code: string) =>
    request(app.getHttpServer()).post('/auth/verify').send({ phone, code });
  const codeSentTo = (phone: string): string =>
    /\b(\d{6})\b/.exec(sms.lastTo(phone)?.body ?? '')?.[1] as string;
  const wrongCodeFor = (code: string): string => (code === '000000' ? '000001' : '000000');

  it('gives a guesser only a handful of tries, however often they ask for a new code', async () => {
    const earlierCodes: string[] = [];
    let accepted = 0;
    for (let round = 0; round < OTP_REQUEST_LIMIT; round += 1) {
      await requestCode(ATTACKED).expect(202);
      const code = codeSentTo(ATTACKED_E164);
      for (let guess = 0; guess < OTP_MAX_ATTEMPTS; guess += 1) {
        await verify(ATTACKED, wrongCodeFor(code)).expect(401);
        accepted += 1;
      }
      earlierCodes.push(code);
    }

    // The newest code is used up, so even the right code is refused; so are all the older ones.
    for (const code of earlierCodes) {
      await verify(ATTACKED, code).expect(401);
    }
    // And no further code can be asked for until the window has passed.
    await requestCode(ATTACKED).expect(429);
    await verify(ATTACKED, earlierCodes.at(-1) as string).expect(401);

    const { rows } = await testDb.client.query(
      'SELECT count(*)::int AS codes, max(attempts)::int AS most FROM otp_challenges',
    );
    expect(rows[0]).toEqual({ codes: OTP_REQUEST_LIMIT, most: OTP_MAX_ATTEMPTS });
    expect(accepted).toBe(OTP_REQUEST_LIMIT * OTP_MAX_ATTEMPTS);
    expect(sms.sent).toHaveLength(OTP_REQUEST_LIMIT);
  });

  it('texts a flooded number only a few times', async () => {
    const statuses: number[] = [];
    for (let count = 0; count < 20; count += 1) {
      statuses.push((await requestCode(ATTACKED)).status);
    }

    expect(statuses.filter((status) => status === 202)).toHaveLength(OTP_REQUEST_LIMIT);
    expect(statuses.filter((status) => status === 429)).toHaveLength(20 - OTP_REQUEST_LIMIT);
    expect(sms.sent).toHaveLength(OTP_REQUEST_LIMIT);
  });

  it('does not reveal who is a member: a wrong code gets the same answer for everyone', async () => {
    await insertUser(testDb.client, hasher.phoneHash(MEMBER_PHONE));
    await requestCode('07700 900124').expect(202);
    await requestCode('07700 900125').expect(202);
    const neverAsked = '07700 900126';

    const answers = [];
    for (const [phone, e164] of [
      ['07700 900124', MEMBER_PHONE],
      ['07700 900125', STRANGER_PHONE],
    ] as const) {
      answers.push(await verify(phone, wrongCodeFor(codeSentTo(e164))));
    }
    answers.push(await verify(neverAsked, '123456'));

    expect(answers.map((answer) => answer.status)).toEqual([401, 401, 401]);
    expect(answers.map((answer) => answer.body)).toEqual([
      answers[0]?.body,
      answers[0]?.body,
      answers[0]?.body,
    ]);
    expect(JSON.stringify(answers[0]?.body)).not.toMatch(/member|account|exist/i);
  });

  it('keeps one number’s limits from affecting another’s', async () => {
    for (let count = 0; count < OTP_REQUEST_LIMIT + 1; count += 1) {
      await requestCode(ATTACKED);
    }

    await requestCode('07700 900125').expect(202);
    await requestCode(ATTACKED).expect(429);
  });
});
