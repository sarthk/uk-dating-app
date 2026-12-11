import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { EnvFieldKeyProvider, LOCAL_DEV_KEY } from '../src/crypto/field-encryption.js';
import { getVerificationResult } from '../src/database/special-category.js';
import { MockVerificationProvider } from '../src/verification/mock-verification-provider.js';
import { VerificationService } from '../src/verification/verification.service.js';
import { adminUrl, createTestDatabase, type TestDatabase } from './helpers/test-database.js';

describe.skipIf(!adminUrl)('VerificationService.recordResult against a real database', () => {
  const keys = new EnvFieldKeyProvider(LOCAL_DEV_KEY, 'test');
  let testDb: TestDatabase;
  let pool: pg.Pool;
  let service: VerificationService;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    pool = new pg.Pool({ connectionString: testDb.url });
    service = new VerificationService(pool, new MockVerificationProvider(), keys, {
      hasConsent: () => Promise.resolve(true),
    });
  });

  afterAll(async () => {
    await pool.end();
    await testDb.drop();
  });

  beforeEach(async () => {
    await testDb.client.query('TRUNCATE users CASCADE');
  });

  async function pendingCheck(status = 'pending'): Promise<{ userId: string; checkId: string }> {
    const { rows } = await testDb.client.query<{ id: string }>(
      "INSERT INTO users (phone_hash, dob, status) VALUES ($1, '1995-05-05', $2) RETURNING id",
      [randomBytes(8).toString('hex'), status],
    );
    const userId = (rows[0] as { id: string }).id;
    const check = await testDb.client.query<{ id: string }>(
      "INSERT INTO verifications (user_id, method, vendor_ref) VALUES ($1, 'face_check', 'mock-1') RETURNING id",
      [userId],
    );
    return { userId, checkId: (check.rows[0] as { id: string }).id };
  }

  const statusOf = async (userId: string): Promise<string> => {
    const { rows } = await testDb.client.query<{ status: string }>(
      'SELECT status FROM users WHERE id = $1',
      [userId],
    );
    return (rows[0] as { status: string }).status;
  };

  const queueSize = async (userId: string): Promise<number> => {
    const { rows } = await testDb.client.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM verification_reviews WHERE user_id = $1',
      [userId],
    );
    return (rows[0] as { n: number }).n;
  };

  it('a pass verifies a pending member, stores the result encrypted and queues nothing', async () => {
    const { userId, checkId } = await pendingCheck();
    await expect(service.recordResult(checkId, 'passed')).resolves.toBe(true);
    expect(await statusOf(userId)).toBe('verified');
    expect(await queueSize(userId)).toBe(0);
    expect(await getVerificationResult(pool, keys, checkId)).toBe('passed');
    const { rows } = await testDb.client.query(
      'SELECT result_encrypted, checked_at FROM verifications WHERE id = $1',
      [checkId],
    );
    expect(rows[0].checked_at).not.toBeNull();
    expect((rows[0].result_encrypted as Buffer).toString('utf8')).not.toContain('passed');
  });

  it('a fail leaves the member pending and queues one open review', async () => {
    const { userId, checkId } = await pendingCheck();
    await expect(service.recordResult(checkId, 'failed')).resolves.toBe(true);
    expect(await statusOf(userId)).toBe('pending');
    expect(await getVerificationResult(pool, keys, checkId)).toBe('failed');
    const { rows } = await testDb.client.query(
      'SELECT verification_id, status FROM verification_reviews WHERE user_id = $1',
      [userId],
    );
    expect(rows).toEqual([{ verification_id: checkId, status: 'open' }]);
  });

  it('an under-18 estimate suspends a pending member, queues a review and never verifies (#23)', async () => {
    const { userId, checkId } = await pendingCheck();
    await expect(service.recordResult(checkId, 'under_age')).resolves.toBe(true);
    expect(await statusOf(userId)).toBe('suspended');
    expect(await getVerificationResult(pool, keys, checkId)).toBe('under_age');
    expect(await queueSize(userId)).toBe(1);
  });

  it('an under-18 estimate cannot be overturned by a later pass for the same session', async () => {
    const { userId, checkId } = await pendingCheck();
    await service.recordResult(checkId, 'under_age');
    await expect(service.recordResult(checkId, 'passed')).resolves.toBe(false);
    expect(await statusOf(userId)).toBe('suspended');
  });

  it('an under-18 estimate from a second session suspends a member another session already verified (#34)', async () => {
    const { userId, checkId } = await pendingCheck();
    const second = await testDb.client.query<{ id: string }>(
      "INSERT INTO verifications (user_id, method, vendor_ref) VALUES ($1, 'face_check', 'mock-2') RETURNING id",
      [userId],
    );
    const secondId = (second.rows[0] as { id: string }).id;
    await service.recordResult(checkId, 'passed');
    expect(await statusOf(userId)).toBe('verified');
    await expect(service.recordResult(secondId, 'under_age')).resolves.toBe(true);
    expect(await statusOf(userId)).toBe('suspended');
    expect(await queueSize(userId)).toBe(1);
  });

  it('records a result only once: a repeated or contradicting delivery changes nothing', async () => {
    const { userId, checkId } = await pendingCheck();
    await service.recordResult(checkId, 'failed');
    await expect(service.recordResult(checkId, 'passed')).resolves.toBe(false);
    await expect(service.recordResult(checkId, 'failed')).resolves.toBe(false);
    expect(await statusOf(userId)).toBe('pending');
    expect(await queueSize(userId)).toBe(1);
    expect(await getVerificationResult(pool, keys, checkId)).toBe('failed');
  });

  it('does nothing for an unknown session', async () => {
    await expect(
      service.recordResult('00000000-0000-4000-8000-000000000000', 'passed'),
    ).resolves.toBe(false);
  });

  it('never verifies a suspended member', async () => {
    const { userId, checkId } = await pendingCheck('suspended');
    await service.recordResult(checkId, 'passed');
    expect(await statusOf(userId)).toBe('suspended');
  });

  it('keeps the review queue closed to members (no grant, no policy)', async () => {
    const { userId, checkId } = await pendingCheck();
    await service.recordResult(checkId, 'failed');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE app_user');
      await client.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
      await expect(client.query('SELECT * FROM verification_reviews')).rejects.toThrow(
        /permission denied/,
      );
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
