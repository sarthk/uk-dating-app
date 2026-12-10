import {
  AuthRecordRetention,
  AUTH_RECORD_GRACE_SECONDS,
} from '../src/auth/auth-record-retention.js';
import { adminUrl, createTestDatabase, type TestDatabase } from './helpers/test-database.js';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const ago = (seconds: number): Date => new Date(NOW.getTime() - seconds * 1000);
const DAY = 86_400;

describe.skipIf(!adminUrl)('AuthRecordRetention.sweep', () => {
  let testDb: TestDatabase;
  let retention: AuthRecordRetention;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  });
  afterAll(async () => {
    await testDb.drop();
  });
  beforeEach(async () => {
    await testDb.client.query('TRUNCATE otp_challenges, otp_request_limits, under_age_lockouts');
    retention = new AuthRecordRetention(testDb.client, () => NOW);
  });

  const hashes = async (table: string): Promise<string[]> => {
    const { rows } = await testDb.client.query<{ phone_hash: string }>(
      `SELECT phone_hash FROM ${table} ORDER BY phone_hash`,
    );
    return rows.map((r) => r.phone_hash);
  };

  it('deletes codes expired or closed beyond the grace period and keeps the rest', async () => {
    const past = AUTH_RECORD_GRACE_SECONDS + 60;
    const within = AUTH_RECORD_GRACE_SECONDS - 60;
    await testDb.client.query(
      `INSERT INTO otp_challenges (phone_hash, code_hash, expires_at, closed_at) VALUES
        ('old-expired', 'x', $1, NULL),
        ('old-closed', 'x', $4, $2),
        ('recent-expired', 'x', $3, NULL),
        ('recent-closed', 'x', $4, $3),
        ('live', 'x', $5, NULL)`,
      [ago(past), ago(past), ago(within), NOW, new Date(NOW.getTime() + 600_000)],
    );

    const counts = await retention.sweep();

    expect(counts.otpChallenges).toBe(2);
    expect(await hashes('otp_challenges')).toEqual(['live', 'recent-closed', 'recent-expired']);
  });

  it('deletes request counters whose daily window ended beyond the grace period', async () => {
    await testDb.client.query(
      `INSERT INTO otp_request_limits (phone_hash, window_start, requests, day_window_start, day_requests) VALUES
        ('old', $1, 3, $1, 10),
        ('daily-still-running', $2, 3, $3, 10),
        ('just-ended', $2, 1, $4, 1)`,
      [
        ago(DAY + AUTH_RECORD_GRACE_SECONDS + 60),
        ago(AUTH_RECORD_GRACE_SECONDS + 60),
        ago(DAY - 600),
        ago(DAY + AUTH_RECORD_GRACE_SECONDS - 60),
      ],
    );

    const counts = await retention.sweep();

    expect(counts.otpRequestLimits).toBe(1);
    expect(await hashes('otp_request_limits')).toEqual(['daily-still-running', 'just-ended']);
  });

  it('deletes under-18 lockouts that ended beyond the grace period and keeps live ones', async () => {
    await testDb.client.query(
      `INSERT INTO under_age_lockouts (phone_hash, locked_until) VALUES
        ('ended-long-ago', $1), ('ended-recently', $2), ('still-locked', $3)`,
      [ago(AUTH_RECORD_GRACE_SECONDS + 60), ago(60), new Date(NOW.getTime() + 86_400_000)],
    );

    const counts = await retention.sweep();

    expect(counts.underAgeLockouts).toBe(1);
    expect(await hashes('under_age_lockouts')).toEqual(['ended-recently', 'still-locked']);
  });

  it('does nothing on empty tables', async () => {
    expect(await retention.sweep()).toEqual({
      otpChallenges: 0,
      otpRequestLimits: 0,
      underAgeLockouts: 0,
    });
  });
});
