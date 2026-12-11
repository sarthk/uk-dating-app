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
import { CONSENT_WORDING_VERSION, PROMPT_QUESTIONS } from '@uk-dating-app/shared';
import { adminUrl, createTestDatabase, type TestDatabase } from './helpers/test-database.js';

describe.skipIf(!adminUrl)('GET /me and PATCH /me against a real database', () => {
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

  async function insertUser(status = 'pending'): Promise<string> {
    const { rows } = await testDb.client.query<{ id: string }>(
      "INSERT INTO users (phone_hash, dob, status) VALUES ($1, '1995-05-05', $2) RETURNING id",
      [randomBytes(8).toString('hex'), status],
    );
    return (rows[0] as { id: string }).id;
  }

  const get = async (userId: string) =>
    request(app.getHttpServer())
      .get('/me')
      .set('Authorization', `Bearer ${await tokens.issueMember(userId)}`);

  const patch = async (userId: string, body: object) =>
    request(app.getHttpServer())
      .patch('/me')
      .set('Authorization', `Bearer ${await tokens.issueMember(userId)}`)
      .send(body);

  const profileRows = async (userId: string) =>
    (
      await testDb.client.query('SELECT display_name, bio, goal FROM profiles WHERE user_id = $1', [
        userId,
      ])
    ).rows;

  it('shows a new member with no profile yet', async () => {
    const id = await insertUser();
    const response = await get(id).then((r) => r);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id, status: 'pending', profile: null });
  });

  it('creates the profile on the first save and returns it', async () => {
    const id = await insertUser();
    const response = await patch(id, { displayName: 'Amira', goal: 'long-term', bio: 'Hi' });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id,
      status: 'pending',
      profile: {
        displayName: 'Amira',
        bio: 'Hi',
        goal: 'long-term',
        prompts: [],
        interests: [],
        availability: [],
        visibility: { gender: 'only_me', orientation: 'only_me' },
        gender: null,
        orientation: null,
      },
    });
    expect((await get(id)).body).toEqual(response.body);
  });

  it('refuses a first save without a name or without a goal, and creates nothing', async () => {
    const id = await insertUser();
    expect((await patch(id, { displayName: 'Amira' })).status).toBe(422);
    expect((await patch(id, { goal: 'long-term' })).status).toBe(422);
    expect((await patch(id, { bio: 'Hi' })).status).toBe(422);
    expect(await profileRows(id)).toEqual([]);
  });

  it('changes only the fields sent', async () => {
    const id = await insertUser();
    await patch(id, { displayName: 'Amira', goal: 'long-term', bio: 'Hi' });

    await patch(id, { goal: 'not-sure' });
    expect(await profileRows(id)).toEqual([{ display_name: 'Amira', bio: 'Hi', goal: 'not-sure' }]);

    await patch(id, { displayName: 'Amira K' });
    expect(await profileRows(id)).toEqual([
      { display_name: 'Amira K', bio: 'Hi', goal: 'not-sure' },
    ]);
  });

  it('clears the bio with null or an empty string, never the goal', async () => {
    const id = await insertUser();
    await patch(id, { displayName: 'Amira', goal: 'long-term', bio: 'Hi' });

    expect((await patch(id, { bio: null })).body.profile.bio).toBeNull();
    await patch(id, { bio: 'Back again' });
    expect((await patch(id, { bio: '  ' })).body.profile.bio).toBeNull();

    expect((await patch(id, { goal: null })).status).toBe(400);
    expect((await profileRows(id))[0]).toMatchObject({ goal: 'long-term' });
  });

  it('stores prompts, interests and availability, each replacing the whole list', async () => {
    const id = await insertUser();
    const prompts = [{ question: PROMPT_QUESTIONS[0], answer: 'a walk round Roundhay Park' }];
    const availability = [
      { day: 'sat', part: 'morning' },
      { day: 'wed', part: 'evening' },
    ];
    const first = await patch(id, {
      displayName: 'Amira',
      goal: 'long-term',
      prompts,
      interests: ['hiking', 'board games'],
      availability,
    });
    expect(first.status).toBe(200);
    expect(first.body.profile).toMatchObject({
      prompts,
      interests: ['hiking', 'board games'],
      availability,
    });

    // Fields not sent stay as they were; a sent list replaces the old one; [] clears it.
    const second = await patch(id, { interests: ['cooking'], availability: [] });
    expect(second.body.profile).toMatchObject({
      prompts,
      interests: ['cooking'],
      availability: [],
    });
    expect((await patch(id, { prompts: [] })).body.profile.prompts).toEqual([]);
  });

  it('keeps gender and orientation to the member only until they choose otherwise', async () => {
    const id = await insertUser();
    const first = await patch(id, {
      displayName: 'Amira',
      goal: 'long-term',
      visibility: { gender: 'everyone' },
    });
    expect(first.body.profile.visibility).toEqual({ gender: 'everyone', orientation: 'only_me' });

    // A setting sent changes only that field; fields not sent, and other profile fields, stay put.
    const second = await patch(id, { visibility: { orientation: 'matches' } });
    expect(second.body.profile.visibility).toEqual({ gender: 'everyone', orientation: 'matches' });
    expect((await patch(id, { bio: 'Hi' })).body.profile.visibility).toEqual({
      gender: 'everyone',
      orientation: 'matches',
    });
    expect((await get(id)).body.profile.visibility).toEqual({
      gender: 'everyone',
      orientation: 'matches',
    });
  });

  it('rejects an unknown visibility field or level without changing the saved setting', async () => {
    const id = await insertUser();
    await patch(id, { displayName: 'Amira', goal: 'long-term', visibility: { gender: 'matches' } });
    expect((await patch(id, { visibility: { gender: 'public' } })).status).toBe(400);
    expect((await patch(id, { visibility: { age: 'everyone' } })).status).toBe(400);
    expect((await patch(id, { visibility: {} })).status).toBe(400);
    expect((await get(id)).body.profile.visibility.gender).toBe('matches');
  });

  describe('who they want to meet', () => {
    const answers = { category: 'woman', wantToMeet: ['man', 'non-binary'] };
    const consent = async (userId: string, orientation: boolean) =>
      request(app.getHttpServer())
        .put('/consents')
        .set('Authorization', `Bearer ${await tokens.issueMember(userId)}`)
        .send({
          wordingVersion: CONSENT_WORDING_VERSION,
          face_check: false,
          gender: false,
          orientation,
        });
    const put = async (userId: string, body: object) =>
      request(app.getHttpServer())
        .put('/me/meeting-preference')
        .set('Authorization', `Bearer ${await tokens.issueMember(userId)}`)
        .send(body);
    const read = async (userId: string) =>
      request(app.getHttpServer())
        .get('/me/meeting-preference')
        .set('Authorization', `Bearer ${await tokens.issueMember(userId)}`);
    const storedRow = async (userId: string) =>
      (
        await testDb.client.query(
          'SELECT match_category_encrypted, want_to_meet_encrypted FROM profile_private WHERE user_id = $1',
          [userId],
        )
      ).rows[0];

    it('refuses to save without orientation consent and stores nothing', async () => {
      const id = await insertUser();
      expect((await put(id, answers)).status).toBe(403);
      expect(await storedRow(id)).toBeUndefined();
      expect((await read(id)).body).toEqual({ meetingPreference: null });
    });

    it('saves encrypted answers and reads them back while consent counts', async () => {
      const id = await insertUser();
      await consent(id, true);
      const saved = await put(id, answers);
      expect(saved.status).toBe(200);
      expect(saved.body).toEqual({ meetingPreference: answers });
      expect((await read(id)).body).toEqual({ meetingPreference: answers });
      const row = await storedRow(id);
      expect(row.match_category_encrypted.toString('latin1')).not.toContain('woman');
    });

    it('shows nothing and deletes the values once consent is withdrawn', async () => {
      const id = await insertUser();
      await consent(id, true);
      await put(id, answers);
      await consent(id, false);
      expect((await read(id)).body).toEqual({ meetingPreference: null });
      expect(await storedRow(id)).toMatchObject({
        match_category_encrypted: null,
        want_to_meet_encrypted: null,
      });
      expect((await put(id, answers)).status).toBe(403);
    });

    it("never lets one member read or change another's answers", async () => {
      const first = await insertUser();
      const second = await insertUser();
      await consent(first, true);
      await put(first, answers);
      expect((await read(second)).body).toEqual({ meetingPreference: null });
      expect((await put(second, answers)).status).toBe(403);
      expect(await storedRow(second)).toBeUndefined();
    });
  });

  describe('gender and orientation', () => {
    const consent = async (userId: string, kinds: object) =>
      request(app.getHttpServer())
        .put('/consents')
        .set('Authorization', `Bearer ${await tokens.issueMember(userId)}`)
        .send({ wordingVersion: CONSENT_WORDING_VERSION, face_check: false, ...kinds });

    const stored = async (userId: string) =>
      (
        await testDb.client.query(
          'SELECT gender_encrypted, orientation_encrypted FROM profile_private WHERE user_id = $1',
          [userId],
        )
      ).rows[0];

    it('refuses a value without a current consent and stores nothing', async () => {
      const id = await insertUser();
      await patch(id, { displayName: 'Amira', goal: 'long-term' });
      const response = await patch(id, { gender: 'woman' });
      expect(response.status).toBe(403);
      expect(JSON.stringify(response.body)).not.toContain('woman');
      expect(await stored(id)).toBeUndefined();
      // Only gender is consented to: orientation is still refused.
      await consent(id, { gender: true, orientation: false });
      expect((await patch(id, { orientation: 'bi' })).status).toBe(403);
      expect(await stored(id)).toBeUndefined();
    });

    it('stores each value encrypted, changes one at a time and returns them to the owner', async () => {
      const id = await insertUser();
      await patch(id, { displayName: 'Amira', goal: 'long-term' });
      await consent(id, { gender: true, orientation: true });

      const first = await patch(id, { gender: '  non-binary ' });
      expect(first.status).toBe(200);
      expect(first.body.profile).toMatchObject({ gender: 'non-binary', orientation: null });
      const second = await patch(id, { orientation: 'bisexual' });
      expect(second.body.profile).toMatchObject({ gender: 'non-binary', orientation: 'bisexual' });
      expect((await get(id)).body.profile).toMatchObject({
        gender: 'non-binary',
        orientation: 'bisexual',
      });

      const row = await stored(id);
      expect(row.gender_encrypted.toString('utf8')).not.toContain('non-binary');
      expect(row.orientation_encrypted.toString('utf8')).not.toContain('bisexual');
    });

    it('clears a value with null or an empty string, and needs no consent to do so', async () => {
      const id = await insertUser();
      await patch(id, { displayName: 'Amira', goal: 'long-term' });
      await consent(id, { gender: true, orientation: true });
      await patch(id, { gender: 'woman', orientation: 'straight' });
      await consent(id, { gender: false, orientation: false });
      expect((await patch(id, { gender: null })).status).toBe(200);
      expect((await patch(id, { orientation: '' })).status).toBe(200);
      expect(await stored(id)).toEqual({ gender_encrypted: null, orientation_encrypted: null });
    });

    it('refuses a write that was waiting on the member lock when consent was withdrawn', async () => {
      const id = await insertUser();
      await patch(id, { displayName: 'Amira', goal: 'long-term' });
      await consent(id, { gender: true, orientation: true });

      // Stand in for a withdrawal in progress: hold the same lock, withdraw, then let go.
      const holder = new pg.Client({ connectionString: testDb.url });
      await holder.connect();
      try {
        await holder.query('BEGIN');
        await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `member-consent:${id}`,
        ]);
        const pending = patch(id, { gender: 'woman' });
        for (let tries = 0; tries < 100; tries++) {
          const { rowCount } = await testDb.client.query(
            "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted",
          );
          if (rowCount) break;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        await holder.query('UPDATE member_consents SET withdrawn_at = now() WHERE user_id = $1', [
          id,
        ]);
        await holder.query('COMMIT');
        expect((await pending).status).toBe(403);
        expect(await stored(id)).toBeUndefined();
      } finally {
        await holder.end();
      }
    });

    it('deletes the value when consent is withdrawn and does not bring it back', async () => {
      const id = await insertUser();
      await patch(id, { displayName: 'Amira', goal: 'long-term' });
      await consent(id, { gender: true, orientation: true });
      await patch(id, { gender: 'woman', orientation: 'straight' });

      await consent(id, { gender: false, orientation: true });
      expect((await stored(id)).gender_encrypted).toBeNull();
      expect((await stored(id)).orientation_encrypted).not.toBeNull();
      await consent(id, { gender: true, orientation: true });
      expect((await get(id)).body.profile).toMatchObject({
        gender: null,
        orientation: 'straight',
      });
    });

    it('hides a value whose consent no longer counts, such as one given under old wording', async () => {
      const id = await insertUser();
      await patch(id, { displayName: 'Amira', goal: 'long-term' });
      await consent(id, { gender: true, orientation: true });
      await patch(id, { gender: 'woman' });
      await testDb.client.query("UPDATE member_consents SET wording_version = 'old'");
      expect((await get(id)).body.profile.gender).toBeNull();
    });

    it("needs a profile first and never shows one member the other member's values", async () => {
      const alice = await insertUser();
      const bob = await insertUser();
      await consent(alice, { gender: true, orientation: true });
      expect((await patch(alice, { gender: 'woman' })).status).toBe(422);

      await patch(alice, { displayName: 'Alice', goal: 'long-term', gender: 'woman' });
      await consent(bob, { gender: true, orientation: true });
      await patch(bob, { displayName: 'Bob', goal: 'long-term' });
      expect((await get(bob)).body.profile.gender).toBeNull();
    });

    it('rejects a value that is too long', async () => {
      const id = await insertUser();
      expect((await patch(id, { gender: 'x'.repeat(41) })).status).toBe(400);
    });
  });

  it('rejects an invalid list without changing the saved profile', async () => {
    const id = await insertUser();
    await patch(id, { displayName: 'Amira', goal: 'long-term', interests: ['hiking'] });
    expect((await patch(id, { interests: ['a', 'A'] })).status).toBe(400);
    expect((await patch(id, { prompts: [{ question: 'Anything', answer: 'x' }] })).status).toBe(
      400,
    );
    expect((await patch(id, { availability: [{ day: 'mon', part: 'night' }] })).status).toBe(400);
    expect((await get(id)).body.profile.interests).toEqual(['hiking']);
  });

  it('never lets one member read or change another member', async () => {
    const alice = await insertUser();
    const bob = await insertUser();
    await patch(alice, { displayName: 'Alice', goal: 'long-term' });
    await patch(bob, { displayName: 'Bob', goal: 'short-term' });

    // The id is taken from the token: an id in the body is rejected outright.
    expect((await patch(bob, { displayName: 'Hijack', userId: alice })).status).toBe(400);
    expect((await get(bob)).body.profile.displayName).toBe('Bob');
    expect((await get(alice)).body.profile.displayName).toBe('Alice');
    expect(await profileRows(alice)).toEqual([
      { display_name: 'Alice', bio: null, goal: 'long-term' },
    ]);
  });

  it('cannot change the member status', async () => {
    const id = await insertUser('pending');
    expect(
      (await patch(id, { displayName: 'Amira', goal: 'long-term', status: 'verified' })).status,
    ).toBe(400);
    expect((await get(id)).body.status).toBe('pending');
  });

  it('refuses a suspended member and an unknown member', async () => {
    const suspended = await insertUser('suspended');
    expect((await get(suspended)).status).toBe(403);
    expect((await patch(suspended, { goal: 'long-term' })).status).toBe(403);

    const gone = '5f0f6a3e-0b0c-4a39-8d8a-0e8a2f6f9d11';
    expect((await get(gone)).status).toBe(401);
  });

  it('copes with two first saves arriving together', async () => {
    const id = await insertUser();
    const results = await Promise.all([
      patch(id, { displayName: 'First', goal: 'long-term' }),
      patch(id, { displayName: 'Second', goal: 'short-term' }),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(await profileRows(id)).toHaveLength(1);
  });
});
