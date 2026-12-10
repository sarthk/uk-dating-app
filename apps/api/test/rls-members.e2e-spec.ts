import pg from 'pg';
import { withUser } from '../src/database/with-user.js';
import {
  adminUrl,
  createTestDatabase,
  insertUser,
  type TestDatabase,
} from './helpers/test-database.js';

describe.skipIf(!adminUrl)('row-level security: member tables', () => {
  let testDb: TestDatabase;
  let pool: pg.Pool;
  let alice: string;
  let bob: string;
  let carol: string;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    pool = new pg.Pool({ connectionString: testDb.url, max: 1 });

    alice = await insertUser(testDb.client, 'members-alice');
    bob = await insertUser(testDb.client, 'members-bob');
    carol = await insertUser(testDb.client, 'members-carol');
    for (const [id, name] of [
      [alice, 'Alice'],
      [bob, 'Bob'],
    ] as const) {
      await testDb.client.query(
        "INSERT INTO profiles (user_id, display_name, bio, goal) VALUES ($1, $2, 'original bio', 'long-term')",
        [id, name],
      );
      await testDb.client.query('INSERT INTO preferences (user_id, age_min) VALUES ($1, 25)', [id]);
      await testDb.client.query(
        `INSERT INTO photos (user_id, url, position, moderation_status, ai_generated_score)
         VALUES ($1, $2, 1, 'approved', 0.020)`,
        [id, `local-mock://members/${name}/1.jpg`],
      );
    }
  });

  afterAll(async () => {
    await pool.end();
    await testDb.drop();
  });

  const asAlice = <T>(work: (client: pg.PoolClient) => Promise<T>) => withUser(pool, alice, work);

  it('has row-level security switched on for every member table', async () => {
    const { rows } = await testDb.client.query<{ relrowsecurity: boolean }>(
      "SELECT relrowsecurity FROM pg_class WHERE relname IN ('users', 'profiles', 'preferences', 'photos')",
    );
    expect(rows).toHaveLength(4);
    expect(rows.every((row) => row.relrowsecurity)).toBe(true);
  });

  describe('users', () => {
    it('lets a member see only their own row', async () => {
      const rows = await asAlice(
        async (client) => (await client.query('SELECT id FROM users')).rows,
      );
      expect(rows).toEqual([{ id: alice }]);
    });

    it('never lets a member verify themselves or change their age, phone or account', async () => {
      for (const sql of [
        "UPDATE users SET status = 'verified'",
        "UPDATE users SET dob = '1990-01-01'",
        "UPDATE users SET phone_hash = 'other'",
        'DELETE FROM users',
        "INSERT INTO users (phone_hash, dob) VALUES ('new', '1990-01-01')",
      ]) {
        await expect(asAlice((client) => client.query(sql))).rejects.toThrow(/permission denied/);
      }
      const { rows } = await testDb.client.query('SELECT status FROM users WHERE id = $1', [alice]);
      expect(rows[0]?.status).toBe('pending');
    });
  });

  describe('profiles', () => {
    it("shows only the member's own profile", async () => {
      const rows = await asAlice(
        async (client) => (await client.query('SELECT user_id, bio FROM profiles')).rows,
      );
      expect(rows).toEqual([{ user_id: alice, bio: 'original bio' }]);
    });

    it('lets a member edit their own profile but not anyone else’s', async () => {
      await asAlice(async (client) => {
        await client.query("UPDATE profiles SET bio = 'new bio' WHERE user_id = $1", [alice]);
        const other = await client.query("UPDATE profiles SET bio = 'defaced' WHERE user_id = $1", [
          bob,
        ]);
        expect(other.rowCount).toBe(0);
      });
      const { rows } = await testDb.client.query(
        'SELECT user_id, bio FROM profiles ORDER BY display_name',
      );
      expect(rows).toEqual([
        { user_id: alice, bio: 'new bio' },
        { user_id: bob, bio: 'original bio' },
      ]);
    });

    it('lets a member create their own profile but not one for someone else', async () => {
      const insert = (client: pg.PoolClient, userId: string) =>
        client.query(
          "INSERT INTO profiles (user_id, display_name, goal) VALUES ($1, 'New', 'long-term')",
          [userId],
        );
      await expect(withUser(pool, alice, (client) => insert(client, carol))).rejects.toThrow(
        /row-level security/,
      );
      await expect(withUser(pool, carol, (client) => insert(client, carol))).resolves.toBeDefined();
    });

    it('cannot hand a profile to another member by changing its owner', async () => {
      await expect(
        asAlice((client) =>
          client.query('UPDATE profiles SET user_id = $1 WHERE user_id = $2', [carol, alice]),
        ),
      ).rejects.toThrow();
    });
  });

  describe('preferences', () => {
    it("shows and changes only the member's own", async () => {
      await asAlice(async (client) => {
        const rows = (await client.query('SELECT user_id FROM preferences')).rows;
        expect(rows).toEqual([{ user_id: alice }]);

        await client.query('UPDATE preferences SET age_min = 30 WHERE user_id = $1', [alice]);
        const other = await client.query('UPDATE preferences SET age_min = 18 WHERE user_id = $1', [
          bob,
        ]);
        expect(other.rowCount).toBe(0);
      });
      const { rows } = await testDb.client.query(
        'SELECT age_min FROM preferences WHERE user_id = $1',
        [bob],
      );
      expect(rows[0]?.age_min).toBe(25);
    });
  });

  describe('photos', () => {
    it("shows only the member's own photos", async () => {
      const rows = await asAlice(
        async (client) => (await client.query('SELECT user_id FROM photos')).rows,
      );
      expect(rows).toEqual([{ user_id: alice }]);
    });

    it('adds a new photo as pending with no AI score', async () => {
      await asAlice((client) =>
        client.query(
          "INSERT INTO photos (user_id, url, position) VALUES ($1, 'local-mock://members/a2.jpg', 2)",
          [alice],
        ),
      );
      const { rows } = await testDb.client.query(
        'SELECT moderation_status, ai_generated_score FROM photos WHERE user_id = $1 AND position = 2',
        [alice],
      );
      expect(rows[0]).toEqual({ moderation_status: 'pending', ai_generated_score: null });
    });

    it('cannot approve their own photo, set its AI score or swap its url', async () => {
      await expect(
        asAlice((client) =>
          client.query(
            `INSERT INTO photos (user_id, url, position, moderation_status)
             VALUES ($1, 'local-mock://members/a3.jpg', 3, 'approved')`,
            [alice],
          ),
        ),
      ).rejects.toThrow(/permission denied/);

      for (const sql of [
        "UPDATE photos SET moderation_status = 'approved'",
        'UPDATE photos SET ai_generated_score = 0',
        "UPDATE photos SET url = 'local-mock://members/unmoderated.jpg'",
      ]) {
        await expect(asAlice((client) => client.query(sql))).rejects.toThrow(/permission denied/);
      }
    });

    it('cannot add, move or delete photos belonging to someone else', async () => {
      await asAlice(async (client) => {
        const moved = await client.query('UPDATE photos SET position = 5 WHERE user_id = $1', [
          bob,
        ]);
        expect(moved.rowCount).toBe(0);
        const deleted = await client.query('DELETE FROM photos WHERE user_id = $1', [bob]);
        expect(deleted.rowCount).toBe(0);
      });
      await expect(
        asAlice((client) =>
          client.query(
            "INSERT INTO photos (user_id, url, position) VALUES ($1, 'local-mock://members/b9.jpg', 4)",
            [bob],
          ),
        ),
      ).rejects.toThrow(/row-level security/);

      const { rows } = await testDb.client.query(
        'SELECT position, moderation_status FROM photos WHERE user_id = $1',
        [bob],
      );
      expect(rows).toEqual([{ position: 1, moderation_status: 'approved' }]);
    });

    it('lets a member remove their own photo', async () => {
      const removed = await asAlice((client) =>
        client.query('DELETE FROM photos WHERE user_id = $1 AND position = 2', [alice]),
      );
      expect(removed.rowCount).toBe(1);
    });
  });

  it('shows no rows in any member table when no member is set', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE app_user');
      for (const table of ['users', 'profiles', 'preferences', 'photos']) {
        const { rows } = await client.query(`SELECT count(*)::int AS total FROM ${table}`);
        expect(rows[0]?.total).toBe(0);
      }
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });
});
