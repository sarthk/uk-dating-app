import pg from 'pg';
import { withUser } from '../src/database/with-user.js';
import {
  adminUrl,
  createTestDatabase,
  insertUser,
  type TestDatabase,
} from './helpers/test-database.js';

describe.skipIf(!adminUrl)('daily_batches', () => {
  let testDb: TestDatabase;
  let pool: pg.Pool;
  let alice: string;
  let bob: string;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    pool = new pg.Pool({ connectionString: testDb.url, max: 1 });
    alice = await insertUser(testDb.client, 'batches-alice');
    bob = await insertUser(testDb.client, 'batches-bob');
    for (const [id, other] of [
      [alice, bob],
      [bob, alice],
    ] as const) {
      await testDb.client.query(
        `INSERT INTO daily_batches (user_id, batch_date, candidate_ids, reasons)
         VALUES ($1, '2026-12-11', ARRAY[$2]::uuid[], jsonb_build_object($2::text, 'You both like walking.'))`,
        [id, other],
      );
    }
  });

  afterAll(async () => {
    await pool.end();
    await testDb.drop();
  });

  const asAlice = <T>(work: (client: pg.PoolClient) => Promise<T>) => withUser(pool, alice, work);

  it('lets a member read only their own batch', async () => {
    const rows = await asAlice(
      async (client) => (await client.query('SELECT user_id FROM daily_batches')).rows,
    );
    expect(rows).toEqual([{ user_id: alice }]);
  });

  it('never lets a member write, change or delete a batch', async () => {
    for (const sql of [
      `INSERT INTO daily_batches (user_id, batch_date) VALUES ('${alice}', '2026-12-12')`,
      "UPDATE daily_batches SET candidate_ids = '{}'",
      'DELETE FROM daily_batches',
    ]) {
      await expect(asAlice((client) => client.query(sql))).rejects.toThrow(/permission denied/);
    }
  });

  it('allows one batch per member per day', async () => {
    await expect(
      testDb.client.query(
        `INSERT INTO daily_batches (user_id, batch_date) VALUES ('${alice}', '2026-12-11')`,
      ),
    ).rejects.toThrow(/duplicate key/);
  });

  it('refuses a batch of more than 10 candidates', async () => {
    const eleven = Array.from({ length: 11 }, () => bob);
    await expect(
      testDb.client.query(
        "INSERT INTO daily_batches (user_id, batch_date, candidate_ids) VALUES ($1, '2026-12-13', $2)",
        [alice, eleven],
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it('is removed with the member', async () => {
    await testDb.client.query('DELETE FROM users WHERE id = $1', [bob]);
    const { rows } = await testDb.client.query('SELECT user_id FROM daily_batches');
    expect(rows).toEqual([{ user_id: alice }]);
  });
});
