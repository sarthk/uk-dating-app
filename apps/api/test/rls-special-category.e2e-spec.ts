import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { EnvFieldKeyProvider } from '../src/crypto/field-encryption.js';
import {
  getPrivateProfile,
  getVerificationResult,
  recordVerification,
  savePrivateProfile,
} from '../src/database/special-category.js';
import { withUser } from '../src/database/with-user.js';
import {
  adminUrl,
  createTestDatabase,
  insertUser,
  type TestDatabase,
} from './helpers/test-database.js';

describe.skipIf(!adminUrl)('row-level security: special category data', () => {
  const provider = new EnvFieldKeyProvider(randomBytes(32).toString('base64'), 'test');
  let testDb: TestDatabase;
  let pool: pg.Pool;
  let alice: string;
  let bob: string;
  let aliceVerification: string;
  let bobVerification: string;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    // One connection, so a leak between users would show up on the next query.
    pool = new pg.Pool({ connectionString: testDb.url, max: 1 });

    alice = await insertUser(testDb.client, 'rls-alice');
    bob = await insertUser(testDb.client, 'rls-bob');
    await savePrivateProfile(testDb.client, provider, alice, {
      gender: 'woman',
      orientation: 'lesbian',
    });
    await savePrivateProfile(testDb.client, provider, bob, {
      gender: 'man',
      orientation: 'straight',
    });
    const checkedAt = new Date('2026-12-10T09:00:00Z');
    aliceVerification = await recordVerification(testDb.client, provider, {
      userId: alice,
      method: 'mock',
      vendorRef: 'mock-a',
      result: 'passed',
      checkedAt,
    });
    bobVerification = await recordVerification(testDb.client, provider, {
      userId: bob,
      method: 'mock',
      vendorRef: 'mock-b',
      result: 'needs_review',
      checkedAt,
    });
  });

  afterAll(async () => {
    await pool.end();
    await testDb.drop();
  });

  it('has row-level security switched on for both tables', async () => {
    const { rows } = await testDb.client.query<{ relname: string; relrowsecurity: boolean }>(
      "SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('profile_private', 'verifications')",
    );
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.relrowsecurity)).toBe(true);
  });

  describe('profile_private (gender and orientation)', () => {
    it('lets a member read and decrypt their own', async () => {
      const own = await withUser(pool, alice, (client) =>
        getPrivateProfile(client, provider, alice),
      );
      expect(own).toEqual({ gender: 'woman', orientation: 'lesbian' });
    });

    it("hides another member's row completely", async () => {
      await withUser(pool, alice, async (client) => {
        const { rows } = await client.query('SELECT user_id FROM profile_private');
        expect(rows).toEqual([{ user_id: alice }]);

        const other = await client.query('SELECT * FROM profile_private WHERE user_id = $1', [bob]);
        expect(other.rowCount).toBe(0);
        await expect(getPrivateProfile(client, provider, bob)).resolves.toEqual({
          gender: null,
          orientation: null,
        });
      });
    });

    it("cannot change, overwrite or delete another member's row", async () => {
      await withUser(pool, alice, async (client) => {
        const update = await client.query(
          'UPDATE profile_private SET gender_encrypted = NULL WHERE user_id = $1',
          [bob],
        );
        expect(update.rowCount).toBe(0);
      });
      await expect(
        withUser(pool, alice, (client) =>
          savePrivateProfile(client, provider, bob, { gender: 'woman', orientation: null }),
        ),
      ).rejects.toThrow(/row-level security/);
      await expect(
        withUser(pool, alice, (client) => client.query('DELETE FROM profile_private')),
      ).rejects.toThrow(/permission denied/);

      await expect(getPrivateProfile(testDb.client, provider, bob)).resolves.toEqual({
        gender: 'man',
        orientation: 'straight',
      });
    });

    it('lets a member change their own', async () => {
      await withUser(pool, alice, (client) =>
        savePrivateProfile(client, provider, alice, { gender: 'non-binary', orientation: 'queer' }),
      );
      await expect(getPrivateProfile(testDb.client, provider, alice)).resolves.toEqual({
        gender: 'non-binary',
        orientation: 'queer',
      });
    });
  });

  describe('verifications', () => {
    it('lets a member read only their own result', async () => {
      await withUser(pool, alice, async (client) => {
        const { rows } = await client.query('SELECT id FROM verifications');
        expect(rows).toEqual([{ id: aliceVerification }]);
        await expect(getVerificationResult(client, provider, aliceVerification)).resolves.toBe(
          'passed',
        );
        await expect(getVerificationResult(client, provider, bobVerification)).resolves.toBeNull();
      });
    });

    it('never lets a member write a verification result, so nobody can verify themselves', async () => {
      await expect(
        withUser(pool, alice, (client) =>
          recordVerification(client, provider, {
            userId: alice,
            method: 'self',
            vendorRef: null,
            result: 'passed',
            checkedAt: new Date(),
          }),
        ),
      ).rejects.toThrow(/permission denied/);
      await expect(
        withUser(pool, alice, (client) =>
          client.query("UPDATE verifications SET method = 'self' WHERE user_id = $1", [alice]),
        ),
      ).rejects.toThrow(/permission denied/);
    });
  });

  describe('failing closed', () => {
    it('shows no rows at all when no member is set', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SET LOCAL ROLE app_user');
        for (const table of ['profile_private', 'verifications']) {
          const { rows } = await client.query(`SELECT count(*)::int AS total FROM ${table}`);
          expect(rows[0]?.total).toBe(0);
        }
        await client.query("SELECT set_config('app.current_user_id', '', true)");
        const { rows } = await client.query('SELECT count(*)::int AS total FROM profile_private');
        expect(rows[0]?.total).toBe(0);
        await client.query('ROLLBACK');
      } finally {
        client.release();
      }
    });

    it('refuses a user id that is not a UUID, before touching the database', async () => {
      await expect(withUser(pool, "x'; DROP TABLE users;--", async () => 'ran')).rejects.toThrow(
        /UUID/,
      );
      await expect(withUser(pool, '', async () => 'ran')).rejects.toThrow(/UUID/);
    });

    it('leaves no role or member behind for the next user of the connection', async () => {
      await withUser(pool, alice, async () => undefined);
      const { rows } = await pool.query(
        "SELECT current_user AS role, current_setting('app.current_user_id', true) AS member",
      );
      expect(rows[0]?.role).not.toBe('app_user');
      expect(rows[0]?.member ?? '').toBe('');
    });

    it('rolls everything back when the work fails', async () => {
      const carol = await insertUser(testDb.client, 'rls-carol');
      await expect(
        withUser(pool, carol, async (client) => {
          await savePrivateProfile(client, provider, carol, { gender: 'woman', orientation: null });
          throw new Error('stop');
        }),
      ).rejects.toThrow('stop');
      await expect(getPrivateProfile(testDb.client, provider, carol)).resolves.toEqual({
        gender: null,
        orientation: null,
      });
    });
  });
});
