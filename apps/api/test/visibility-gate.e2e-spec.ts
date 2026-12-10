import pg from 'pg';
import { withUser } from '../src/database/with-user.js';
import {
  adminUrl,
  createTestDatabase,
  insertUser,
  type TestDatabase,
} from './helpers/test-database.js';

describe.skipIf(!adminUrl)('verified-only visibility', () => {
  let testDb: TestDatabase;
  let pool: pg.Pool;
  const ids: Record<string, string> = {};

  const setStatus = (name: string, status: string) =>
    testDb.client.query('UPDATE users SET status = $2 WHERE id = $1', [ids[name], status]);

  const asMember = <T>(name: string, work: (client: pg.PoolClient) => Promise<T>) =>
    withUser(pool, ids[name] as string, work);

  const visibleProfiles = (name: string) =>
    asMember(name, async (client) =>
      (await client.query<{ display_name: string }>('SELECT display_name FROM profiles')).rows
        .map((row) => row.display_name)
        .sort(),
    );

  beforeAll(async () => {
    testDb = await createTestDatabase();
    pool = new pg.Pool({ connectionString: testDb.url, max: 1 });
    for (const [name, status] of [
      ['alice', 'verified'],
      ['bob', 'verified'],
      ['carol', 'pending'],
      ['dave', 'suspended'],
    ] as const) {
      ids[name] = await insertUser(testDb.client, `visibility-${name}`);
      await setStatus(name, status);
      await testDb.client.query(
        "INSERT INTO profiles (user_id, display_name, goal) VALUES ($1, $2, 'long-term')",
        [ids[name], name],
      );
      await testDb.client.query(
        'INSERT INTO profile_private (user_id, gender_encrypted) VALUES ($1, $2)',
        [ids[name], Buffer.from('ciphertext')],
      );
      for (const [position, moderation] of [
        [1, 'approved'],
        [2, 'pending'],
        [3, 'rejected'],
      ] as const) {
        await testDb.client.query(
          'INSERT INTO photos (user_id, url, position, moderation_status) VALUES ($1, $2, $3, $4)',
          [ids[name], `local-mock://visibility/${name}/${position}.jpg`, position, moderation],
        );
      }
    }
  });

  afterAll(async () => {
    await pool.end();
    await testDb.drop();
  });

  it('shows a verified member every verified profile, and no pending or suspended one', async () => {
    expect(await visibleProfiles('alice')).toEqual(['alice', 'bob']);
  });

  it('shows a member who is not verified only their own profile', async () => {
    expect(await visibleProfiles('carol')).toEqual(['carol']);
    expect(await visibleProfiles('dave')).toEqual(['dave']);
  });

  it('shows other members only approved photos, never pending or rejected ones', async () => {
    const urls = await asMember('alice', async (client) =>
      (await client.query<{ url: string }>('SELECT url FROM photos ORDER BY url')).rows.map(
        (row) => row.url,
      ),
    );
    expect(urls).toContain('local-mock://visibility/bob/1.jpg');
    expect(urls).not.toContain('local-mock://visibility/bob/2.jpg');
    expect(urls).not.toContain('local-mock://visibility/bob/3.jpg');
    expect(urls.some((url) => url.includes('/carol/') || url.includes('/dave/'))).toBe(false);
  });

  it('still lets a member see all of their own photos, whatever their status', async () => {
    const count = await asMember('carol', async (client) =>
      Number((await client.query('SELECT count(*) AS n FROM photos')).rows[0]?.n),
    );
    expect(count).toBe(3);
  });

  it('hides a profile as soon as its owner stops being verified', async () => {
    await setStatus('bob', 'suspended');
    expect(await visibleProfiles('alice')).toEqual(['alice']);
    await setStatus('bob', 'verified');
    expect(await visibleProfiles('alice')).toEqual(['alice', 'bob']);
  });

  it('stops a viewer who loses verification from seeing anyone', async () => {
    await setStatus('alice', 'suspended');
    expect(await visibleProfiles('alice')).toEqual(['alice']);
    await setStatus('alice', 'verified');
  });

  it('shows nothing when no member is signed in', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE app_user');
      expect((await client.query('SELECT 1 FROM profiles')).rows).toHaveLength(0);
      expect((await client.query('SELECT 1 FROM photos')).rows).toHaveLength(0);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('does not open up anything else: users, special category data and verifications stay private', async () => {
    await asMember('alice', async (client) => {
      expect((await client.query('SELECT id FROM users')).rows).toEqual([{ id: ids.alice }]);
      expect(
        (await client.query<{ user_id: string }>('SELECT user_id FROM profile_private')).rows,
      ).toEqual([{ user_id: ids.alice }]);
      expect(
        (await client.query('SELECT 1 FROM verifications WHERE user_id <> $1', [ids.alice])).rows,
      ).toHaveLength(0);
    });
  });

  it('never lets a member change or remove another member’s profile or photos', async () => {
    await asMember('alice', async (client) => {
      const updated = await client.query(
        "UPDATE profiles SET bio = 'hijacked' WHERE user_id = $1",
        [ids.bob],
      );
      expect(updated.rowCount).toBe(0);
      const deleted = await client.query('DELETE FROM photos WHERE user_id = $1', [ids.bob]);
      expect(deleted.rowCount).toBe(0);
    });
    const { rows } = await testDb.client.query('SELECT bio FROM profiles WHERE user_id = $1', [
      ids.bob,
    ]);
    expect(rows[0]?.bio).toBeNull();
  });

  it('cannot be called by the public role directly', async () => {
    const { rows } = await testDb.client.query<{ public_can_run: boolean }>(
      `SELECT coalesce(proacl::text ~ '(^\\{|,)=X', false) AS public_can_run
         FROM pg_proc WHERE proname = 'app_can_see_member'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.public_can_run).toBe(false);
  });
});
