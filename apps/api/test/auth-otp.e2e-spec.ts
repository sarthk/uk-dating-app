import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { AuthHasher } from '../src/auth/auth-hasher.js';
import { SessionTokens } from '../src/auth/session-tokens.js';
import { MockSmsProvider } from '../src/auth/sms/mock-sms-provider.js';
import { SMS_PROVIDER } from '../src/auth/sms/sms-provider.js';
import { DatabaseService } from '../src/database/database.service.js';
import {
  adminUrl,
  createTestDatabase,
  insertUser,
  type TestDatabase,
} from './helpers/test-database.js';

describe.skipIf(!adminUrl)('POST /auth/otp against a real database', () => {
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
    await testDb.client.query('TRUNCATE otp_challenges, otp_request_limits');
  });

  it('texts a code to the number and stores only hashes', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/otp')
      .send({ phone: '07700 900123' })
      .expect(202);

    expect(response.body).toEqual({ expiresInSeconds: 600 });
    const code = /\b(\d{6})\b/.exec(sms.lastTo('+447700900123')?.body ?? '')?.[1] as string;
    expect(code).toMatch(/^\d{6}$/);
    expect(JSON.stringify(response.body)).not.toContain(code);

    const { rows } = await testDb.client.query('SELECT * FROM otp_challenges');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.phone_hash).toBe(hasher.phoneHash('+447700900123'));
    expect(JSON.stringify(rows)).not.toContain(code);
  });

  it('treats different spellings of one number as the same number', async () => {
    for (const phone of ['07700 900123', '+44 7700 900123']) {
      await request(app.getHttpServer()).post('/auth/otp').send({ phone }).expect(202);
    }

    const { rows } = await testDb.client.query(
      'SELECT count(*) FILTER (WHERE closed_at IS NULL)::int AS open, count(*)::int AS total FROM otp_challenges',
    );
    expect(rows[0]).toEqual({ open: 1, total: 2 });
  });

  it('sends nothing and stores nothing for an invalid number', async () => {
    await request(app.getHttpServer())
      .post('/auth/otp')
      .send({ phone: '0113 496 0123' })
      .expect(400);

    expect(sms.sent).toHaveLength(0);
    const { rows } = await testDb.client.query('SELECT count(*)::int AS total FROM otp_challenges');
    expect(rows[0]?.total).toBe(0);
  });

  it('refuses a fourth code request for a number with 429, the same for members and strangers', async () => {
    await insertUser(testDb.client, hasher.phoneHash('+447700900124'));
    const outcome = async (phone: string) => {
      const statuses: number[] = [];
      let last: request.Response | undefined;
      for (let count = 0; count < 4; count += 1) {
        last = await request(app.getHttpServer()).post('/auth/otp').send({ phone });
        statuses.push(last.status);
      }
      return { statuses, body: last?.body, retryAfter: last?.headers['retry-after'] };
    };

    const member = await outcome('07700 900124');
    const stranger = await outcome('07700 900125');

    expect(member.statuses).toEqual([202, 202, 202, 429]);
    expect(stranger).toEqual(member);
    expect(member.retryAfter).toMatch(/^\d+$/);
    expect(sms.sent).toHaveLength(6);
  });
});
