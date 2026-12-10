import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { AuthHasher } from '../src/auth/auth-hasher.js';
import { OTP_TTL_SECONDS, OtpService } from '../src/auth/otp.service.js';
import { MockSmsProvider } from '../src/auth/sms/mock-sms-provider.js';
import type { SmsProvider } from '../src/auth/sms/sms-provider.js';
import { withUser } from '../src/database/with-user.js';
import {
  adminUrl,
  createTestDatabase,
  insertUser,
  type TestDatabase,
} from './helpers/test-database.js';

const PHONE = '+447700900123';
const NOW = new Date('2026-12-10T09:00:00.000Z');

describe.skipIf(!adminUrl)('OtpService.requestCode', () => {
  const hasher = new AuthHasher(randomBytes(32).toString('base64'), 'test');
  let testDb: TestDatabase;
  let sms: MockSmsProvider;
  let service: OtpService;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  });

  afterAll(async () => {
    await testDb.drop();
  });

  beforeEach(async () => {
    await testDb.client.query('TRUNCATE otp_challenges');
    sms = new MockSmsProvider();
    service = new OtpService(testDb.client, hasher, sms, () => NOW);
  });

  const codeSentTo = (phone: string): string => {
    const match = /\b(\d{6})\b/.exec(sms.lastTo(phone)?.body ?? '');
    return match?.[1] as string;
  };

  it('sends a six digit code to the number and reports when it expires', async () => {
    const { expiresAt } = await service.requestCode(PHONE);

    expect(sms.sent).toHaveLength(1);
    expect(codeSentTo(PHONE)).toMatch(/^\d{6}$/);
    expect(expiresAt.toISOString()).toBe(
      new Date(NOW.getTime() + OTP_TTL_SECONDS * 1000).toISOString(),
    );
    expect(sms.lastTo(PHONE)?.body).toContain('10 minutes');
  });

  it('stores only hashes, never the number or the code', async () => {
    await service.requestCode(PHONE);
    const code = codeSentTo(PHONE);

    const { rows } = await testDb.client.query('SELECT * FROM otp_challenges');
    expect(rows).toHaveLength(1);
    const stored = JSON.stringify(rows[0]);
    expect(stored).not.toContain('7700900123');
    expect(stored).not.toContain(code);

    const phoneHash = hasher.phoneHash(PHONE);
    expect(rows[0]?.phone_hash).toBe(phoneHash);
    expect(rows[0]?.code_hash).toBe(hasher.codeHash(phoneHash, code));
    expect(new Date(rows[0]?.expires_at).toISOString()).toBe('2026-12-10T09:10:00.000Z');
    expect(rows[0]?.attempts).toBe(0);
    expect(rows[0]?.closed_at).toBeNull();
  });

  it('always makes a six digit code, with leading zeros kept', async () => {
    for (let index = 0; index < 60; index += 1) {
      await service.requestCode(PHONE);
      expect(codeSentTo(PHONE)).toMatch(/^\d{6}$/);
    }
  });

  it('closes an older open code when the same number asks again', async () => {
    await service.requestCode(PHONE);
    await service.requestCode(PHONE);

    const { rows } = await testDb.client.query(
      'SELECT closed_at FROM otp_challenges ORDER BY created_at, id',
    );
    expect(rows).toHaveLength(2);
    expect(rows.filter((row) => row.closed_at === null)).toHaveLength(1);
    expect(sms.sent).toHaveLength(2);
  });

  it('does not close codes for other numbers', async () => {
    await service.requestCode(PHONE);
    await service.requestCode('+447700900124');

    const { rows } = await testDb.client.query(
      'SELECT count(*)::int AS open FROM otp_challenges WHERE closed_at IS NULL',
    );
    expect(rows[0]?.open).toBe(2);
  });

  it('fails without leaking the number or code when the SMS cannot be sent', async () => {
    const failing: SmsProvider = {
      send: () => Promise.reject(new Error('provider unavailable')),
    };
    const failingService = new OtpService(testDb.client, hasher, failing, () => NOW);

    await expect(failingService.requestCode(PHONE)).rejects.toThrow('provider unavailable');
    const { rows } = await testDb.client.query('SELECT * FROM otp_challenges');
    expect(JSON.stringify(rows)).not.toContain('7700900123');
  });

  it('is not readable or writable by signed-in members', async () => {
    await service.requestCode(PHONE);
    const member = await insertUser(testDb.client, 'otp-member');
    const pool = new pg.Pool({ connectionString: testDb.url, max: 1 });
    try {
      await expect(
        withUser(pool, member, (client) => client.query('SELECT * FROM otp_challenges')),
      ).rejects.toThrow(/permission denied/);
      await expect(
        withUser(pool, member, (client) => client.query('DELETE FROM otp_challenges')),
      ).rejects.toThrow(/permission denied/);
    } finally {
      await pool.end();
    }
  });
});
