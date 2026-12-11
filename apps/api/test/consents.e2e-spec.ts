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
import { adminUrl, createTestDatabase, type TestDatabase } from './helpers/test-database.js';

describe.skipIf(!adminUrl)('/consents against a real database', () => {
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
      .get('/consents')
      .set('Authorization', await as(userId));
  const put = async (userId: string, body: Record<string, unknown>) =>
    request(app.getHttpServer())
      .put('/consents')
      .set('Authorization', await as(userId))
      .send(body);
  const choose = (gender: boolean, orientation: boolean, faceCheck: boolean) => ({
    wordingVersion: CONSENT_WORDING_VERSION,
    gender,
    orientation,
    face_check: faceCheck,
  });
  const rowsFor = async (userId: string) =>
    (
      await testDb.client.query(
        'SELECT kind, wording_version, withdrawn_at FROM member_consents WHERE user_id = $1 ORDER BY kind, given_at',
        [userId],
      )
    ).rows;

  it('starts with nothing consented: never pre-set', async () => {
    const id = await insertUser();
    const response = await get(id);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      wordingVersion: CONSENT_WORDING_VERSION,
      gender: false,
      orientation: false,
      face_check: false,
    });
  });

  it('records each consent with its wording version and answers with what counts', async () => {
    const id = await insertUser();
    const response = await put(id, choose(false, true, true));
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ gender: false, orientation: true, face_check: true });
    const rows = await rowsFor(id);
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.wording_version === CONSENT_WORDING_VERSION)).toBe(true);
    expect((await get(id)).body).toMatchObject({ orientation: true, face_check: true });
  });

  it('deletes who they want to meet when orientation consent is withdrawn, not for gender', async () => {
    const userId = await insertUser();
    await testDb.client.query(
      `INSERT INTO profile_private (user_id, match_category_encrypted, want_to_meet_encrypted)
       VALUES ($1, '\\x01', '\\x02')`,
      [userId],
    );
    const stored = async () =>
      (
        await testDb.client.query(
          'SELECT match_category_encrypted, want_to_meet_encrypted FROM profile_private WHERE user_id = $1',
          [userId],
        )
      ).rows[0] as {
        match_category_encrypted: Buffer | null;
        want_to_meet_encrypted: Buffer | null;
      };
    const send = async (gender: boolean, orientation: boolean) =>
      request(app.getHttpServer())
        .put('/consents')
        .set('Authorization', await as(userId))
        .send({ wordingVersion: CONSENT_WORDING_VERSION, gender, orientation, face_check: false });

    await send(false, true);
    expect((await stored()).want_to_meet_encrypted).not.toBeNull();
    await send(true, false);
    expect(await stored()).toEqual({
      match_category_encrypted: null,
      want_to_meet_encrypted: null,
    });
  });

  it('is idempotent: repeating a choice adds no second record', async () => {
    const id = await insertUser();
    await put(id, choose(true, true, true));
    await put(id, choose(true, true, true));
    expect(await rowsFor(id)).toHaveLength(3);
  });

  it('records a withdrawal and keeps the history', async () => {
    const id = await insertUser();
    await put(id, choose(true, true, true));
    const response = await put(id, choose(true, false, true));
    expect(response.body).toMatchObject({ orientation: false, face_check: true });
    const orientation = (await rowsFor(id)).filter((row) => row.kind === 'orientation');
    expect(orientation).toHaveLength(1);
    expect(orientation[0]?.withdrawn_at).not.toBeNull();
    // Agreeing again later adds a fresh record next to the withdrawn one.
    await put(id, choose(true, true, true));
    expect((await rowsFor(id)).filter((row) => row.kind === 'orientation')).toHaveLength(2);
  });

  it('refuses wording the member did not see with 409 and records nothing', async () => {
    const id = await insertUser();
    const response = await put(id, { ...choose(true, true, true), wordingVersion: 'old' });
    expect(response.status).toBe(409);
    expect(await rowsFor(id)).toHaveLength(0);
  });

  it('does not count a consent given under older wording', async () => {
    const id = await insertUser();
    await testDb.client.query(
      "INSERT INTO member_consents (user_id, kind, wording_version) VALUES ($1, 'face_check', 'old')",
      [id],
    );
    expect((await get(id)).body.face_check).toBe(false);
    // Confirming again closes the old record and records the new wording.
    expect((await put(id, choose(false, false, true))).body.face_check).toBe(true);
    expect(await rowsFor(id)).toHaveLength(2);
  });

  it('rejects missing, extra or non-boolean fields with 400', async () => {
    const id = await insertUser();
    expect((await put(id, { wordingVersion: CONSENT_WORDING_VERSION })).status).toBe(400);
    expect((await put(id, { ...choose(true, true, true), userId: 'someone-else' })).status).toBe(
      400,
    );
    expect((await put(id, { ...choose(true, true, true), gender: 'yes' })).status).toBe(400);
  });

  it('only ever changes the caller, whatever the body says', async () => {
    const me = await insertUser();
    const other = await insertUser();
    await put(me, choose(true, true, true));
    expect(await rowsFor(other)).toHaveLength(0);
    expect((await get(other)).body.face_check).toBe(false);
  });

  it('answers 401 without a token and 403 with a sign-up token', async () => {
    expect((await request(app.getHttpServer()).get('/consents')).status).toBe(401);
    const response = await request(app.getHttpServer())
      .put('/consents')
      .set('Authorization', `Bearer ${await tokens.issueSignup('some-hash')}`)
      .send(choose(true, true, true));
    expect(response.status).toBe(403);
  });

  it('lets a member read only their own rows through row-level security', async () => {
    const me = await insertUser();
    const other = await insertUser();
    await put(me, choose(true, true, true));
    await put(other, choose(true, false, false));
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE app_user');
      await client.query("SELECT set_config('app.current_user_id', $1, true)", [other]);
      const { rows } = await client.query('SELECT user_id FROM member_consents');
      expect(rows.every((row) => row.user_id === other)).toBe(true);
      await expect(
        client.query(
          "INSERT INTO member_consents (user_id, kind, wording_version) VALUES ($1, 'face_check', 'x')",
          [other],
        ),
      ).rejects.toThrow();
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });
});
