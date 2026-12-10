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

describe.skipIf(!adminUrl)('POST /auth/verify against a real database', () => {
  const hasher = new AuthHasher(randomBytes(32).toString('base64'), 'test');
  const tokens = new SessionTokens(randomBytes(32).toString('base64'), 'test');
  const sms = new MockSmsProvider();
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
    await testDb.client.query('TRUNCATE otp_challenges, otp_request_limits, users CASCADE');
  });

  async function requestCode(): Promise<string> {
    await request(app.getHttpServer())
      .post('/auth/otp')
      .send({ phone: '07700 900123' })
      .expect(202);
    return /\b(\d{6})\b/.exec(sms.lastTo(phone)?.body ?? '')?.[1] as string;
  }

  it('gives a sign-up token to a new number and creates no member row', async () => {
    const code = await requestCode();

    const response = await request(app.getHttpServer())
      .post('/auth/verify')
      .send({ phone: '07700 900123', code })
      .expect(200);

    expect(response.body.outcome).toBe('signup');
    expect(await tokens.verify(response.body.token)).toEqual({
      scope: 'signup',
      phoneHash: hasher.phoneHash(phone),
    });
    const { rows } = await testDb.client.query('SELECT id FROM users');
    expect(rows).toHaveLength(0);
  });

  it('gives an existing member a member token for their own id', async () => {
    const userId = await insertUser(testDb.client, hasher.phoneHash(phone));
    const code = await requestCode();

    const response = await request(app.getHttpServer())
      .post('/auth/verify')
      .send({ phone: '+44 7700 900123', code })
      .expect(200);

    expect(response.body.outcome).toBe('member');
    expect(await tokens.verify(response.body.token)).toEqual({ scope: 'member', userId });
  });

  it('refuses a wrong code and a reused code', async () => {
    const code = await requestCode();
    const wrong = code === '000000' ? '000001' : '000000';

    await request(app.getHttpServer())
      .post('/auth/verify')
      .send({ phone: '07700 900123', code: wrong })
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/verify')
      .send({ phone: '07700 900123', code })
      .expect(200);
    await request(app.getHttpServer())
      .post('/auth/verify')
      .send({ phone: '07700 900123', code })
      .expect(401);
  });

  it('refuses a code for a number that never asked for one', async () => {
    await request(app.getHttpServer())
      .post('/auth/verify')
      .send({ phone: '07700 900999', code: '123456' })
      .expect(401);
  });
});
