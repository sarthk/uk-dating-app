import pg from 'pg';
import { withUser } from '../src/database/with-user.js';
import {
  adminUrl,
  createTestDatabase,
  insertUser,
  type TestDatabase,
} from './helpers/test-database.js';

describe.skipIf(!adminUrl)('likes', () => {
  let testDb: TestDatabase;
  let pool: pg.Pool;
  let alice: string;
  let bob: string;
  let carol: string;
  let pending: string;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    pool = new pg.Pool({ connectionString: testDb.url, max: 1 });
    alice = await insertUser(testDb.client, 'likes-alice');
    bob = await insertUser(testDb.client, 'likes-bob');
    carol = await insertUser(testDb.client, 'likes-carol');
    pending = await insertUser(testDb.client, 'likes-pending');
    await testDb.client.query("UPDATE users SET status = 'verified' WHERE id = ANY($1)", [
      [alice, bob, carol],
    ]);
  });

  afterAll(async () => {
    await pool.end();
    await testDb.drop();
  });

  const as = <T>(id: string, work: (client: pg.PoolClient) => Promise<T>) =>
    withUser(pool, id, work);
  const like = (from: string, to: string, comment: string | null = null) =>
    as(from, (client) =>
      client.query('INSERT INTO likes (from_id, to_id, comment) VALUES ($1, $2, $3)', [
        from,
        to,
        comment,
      ]),
    );
  const visibleLikes = (id: string) =>
    as(id, async (client) => (await client.query('SELECT from_id, to_id FROM likes')).rows);

  it('lets a verified member like another verified member, with or without a comment', async () => {
    await like(alice, bob, 'Love your walking photos.');
    await like(alice, carol);
    await like(carol, alice);
    expect(await visibleLikes(alice)).toEqual(
      expect.arrayContaining([
        { from_id: alice, to_id: bob },
        { from_id: alice, to_id: carol },
        { from_id: carol, to_id: alice },
      ]),
    );
  });

  it('shows a member only likes they sent or received', async () => {
    expect(await visibleLikes(bob)).toEqual([{ from_id: alice, to_id: bob }]);
  });

  it('refuses a like sent as someone else', async () => {
    await expect(like(bob, carol)).resolves.toBeDefined();
    await expect(
      as(bob, (client) =>
        client.query('INSERT INTO likes (from_id, to_id) VALUES ($1, $2)', [alice, carol]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('refuses a like for a member who is not verified, or from one who is not', async () => {
    await expect(like(alice, pending)).rejects.toThrow(/row-level security/);
    await expect(like(pending, alice)).rejects.toThrow(/row-level security/);
  });

  it('refuses a like for yourself, a second like for the same member and a long comment', async () => {
    await expect(like(alice, alice)).rejects.toThrow(/check constraint|row-level security/);
    await expect(like(alice, bob)).rejects.toThrow(/duplicate key/);
    await expect(like(bob, alice, 'x'.repeat(301))).rejects.toThrow(/check constraint/);
    await expect(like(bob, alice, '')).rejects.toThrow(/check constraint/);
  });

  it('never lets a member change or delete a like', async () => {
    for (const sql of ["UPDATE likes SET comment = 'new'", 'DELETE FROM likes']) {
      await expect(as(alice, (client) => client.query(sql))).rejects.toThrow(/permission denied/);
    }
  });

  it('hides a like received from a member who is no longer verified', async () => {
    await testDb.client.query("UPDATE users SET status = 'suspended' WHERE id = $1", [carol]);
    const toAlice = (await visibleLikes(alice)).filter((row) => row.to_id === alice);
    expect(toAlice).toEqual([]);
    await testDb.client.query("UPDATE users SET status = 'verified' WHERE id = $1", [carol]);
  });

  it('is removed with the member', async () => {
    await testDb.client.query('DELETE FROM users WHERE id = $1', [carol]);
    const { rows } = await testDb.client.query('SELECT count(*)::int AS n FROM likes');
    // Alice to Bob is the only like that did not involve Carol.
    expect(rows).toEqual([{ n: 1 }]);
  });
});
