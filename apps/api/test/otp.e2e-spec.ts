import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { AuthHasher } from '../src/auth/auth-hasher.js';
import {
  OTP_DAILY_REQUEST_LIMIT,
  OTP_DAILY_WINDOW_SECONDS,
  OTP_MAX_ATTEMPTS,
  OTP_REQUEST_LIMIT,
  OTP_REQUEST_WINDOW_SECONDS,
  OTP_TTL_SECONDS,
  OtpRateLimitedError,
  OtpService,
} from '../src/auth/otp.service.js';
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
    await testDb.client.query('TRUNCATE otp_challenges, otp_request_limits');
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
      const phone = `+4477009${String(10000 + index)}`;
      await service.requestCode(phone);
      expect(codeSentTo(phone)).toMatch(/^\d{6}$/);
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

  describe('request limit per number', () => {
    const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
    const limited = (seconds: number) =>
      new OtpService(testDb.client, hasher, sms, () => at(seconds));

    it('allows the limit, then refuses without storing or sending anything more', async () => {
      for (let count = 0; count < OTP_REQUEST_LIMIT; count += 1) {
        await service.requestCode(PHONE);
      }

      await expect(service.requestCode(PHONE)).rejects.toBeInstanceOf(OtpRateLimitedError);
      expect(sms.sent).toHaveLength(OTP_REQUEST_LIMIT);
      const { rows } = await testDb.client.query(
        'SELECT count(*)::int AS total FROM otp_challenges',
      );
      expect(rows[0]?.total).toBe(OTP_REQUEST_LIMIT);
    });

    it('keeps the last code usable when a further request is refused', async () => {
      for (let count = 0; count < OTP_REQUEST_LIMIT; count += 1) {
        await service.requestCode(PHONE);
      }
      const lastCode = codeSentTo(PHONE);
      await expect(service.requestCode(PHONE)).rejects.toBeInstanceOf(OtpRateLimitedError);

      await expect(service.verifyCode(PHONE, lastCode)).resolves.toMatchObject({ verified: true });
    });

    it('says how long to wait, counted from the start of the window', async () => {
      for (let count = 0; count < OTP_REQUEST_LIMIT; count += 1) {
        await service.requestCode(PHONE);
      }

      const error = await limited(100)
        .requestCode(PHONE)
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(OtpRateLimitedError);
      expect((error as OtpRateLimitedError).retryAfterSeconds).toBe(
        OTP_REQUEST_WINDOW_SECONDS - 100,
      );
      expect(String((error as Error).message)).not.toContain('7700900123');
    });

    it('accepts requests again once the window has passed, and starts a fresh count', async () => {
      for (let count = 0; count < OTP_REQUEST_LIMIT; count += 1) {
        await service.requestCode(PHONE);
      }

      const later = limited(OTP_REQUEST_WINDOW_SECONDS);
      for (let count = 0; count < OTP_REQUEST_LIMIT; count += 1) {
        await later.requestCode(PHONE);
      }
      await expect(later.requestCode(PHONE)).rejects.toBeInstanceOf(OtpRateLimitedError);
    });

    it('still refuses one second before the window ends', async () => {
      for (let count = 0; count < OTP_REQUEST_LIMIT; count += 1) {
        await service.requestCode(PHONE);
      }

      await expect(
        limited(OTP_REQUEST_WINDOW_SECONDS - 1).requestCode(PHONE),
      ).rejects.toBeInstanceOf(OtpRateLimitedError);
    });

    it('holds a daily cap even after many 10-minute windows have passed', async () => {
      let sent = 0;
      let refusedAt: number | undefined;
      for (let windowIndex = 0; windowIndex < 6 && refusedAt === undefined; windowIndex += 1) {
        const inWindow = limited(windowIndex * OTP_REQUEST_WINDOW_SECONDS);
        for (let count = 0; count < OTP_REQUEST_LIMIT; count += 1) {
          try {
            await inWindow.requestCode(PHONE);
            sent += 1;
          } catch (error) {
            expect(error).toBeInstanceOf(OtpRateLimitedError);
            refusedAt = windowIndex;
            break;
          }
        }
      }

      expect(sent).toBe(OTP_DAILY_REQUEST_LIMIT);
      expect(refusedAt).toBe(3);
      expect(sms.sent).toHaveLength(OTP_DAILY_REQUEST_LIMIT);

      // A fresh 10-minute window an hour on is still refused, and says to wait for the day window.
      const error = await limited(3600)
        .requestCode(PHONE)
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(OtpRateLimitedError);
      expect((error as OtpRateLimitedError).retryAfterSeconds).toBe(
        OTP_DAILY_WINDOW_SECONDS - 3600,
      );
      expect(sms.sent).toHaveLength(OTP_DAILY_REQUEST_LIMIT);
    });

    it('does not count refused requests against the daily cap, and resets after 24 hours', async () => {
      for (let count = 0; count < OTP_REQUEST_LIMIT; count += 1) {
        await service.requestCode(PHONE);
      }
      for (let count = 0; count < 5; count += 1) {
        await expect(service.requestCode(PHONE)).rejects.toBeInstanceOf(OtpRateLimitedError);
      }
      const { rows } = await testDb.client.query('SELECT day_requests FROM otp_request_limits');
      expect(rows[0]?.day_requests).toBe(OTP_REQUEST_LIMIT);

      const nextDay = limited(OTP_DAILY_WINDOW_SECONDS);
      for (let count = 0; count < OTP_REQUEST_LIMIT; count += 1) {
        await nextDay.requestCode(PHONE);
      }
      await expect(nextDay.requestCode(PHONE)).rejects.toBeInstanceOf(OtpRateLimitedError);
    });

    it('counts each number separately', async () => {
      for (let count = 0; count < OTP_REQUEST_LIMIT; count += 1) {
        await service.requestCode(PHONE);
      }

      await expect(service.requestCode('+447700900124')).resolves.toBeDefined();
    });

    it('lets no more than the limit through when many requests arrive at once', async () => {
      const pool = new pg.Pool({ connectionString: testDb.url, max: 10 });
      try {
        const parallel = new OtpService(pool, hasher, sms, () => NOW);
        const results = await Promise.allSettled(
          Array.from({ length: 12 }, () => parallel.requestCode(PHONE)),
        );

        expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(
          OTP_REQUEST_LIMIT,
        );
        expect(sms.sent).toHaveLength(OTP_REQUEST_LIMIT);
      } finally {
        await pool.end();
      }
    });

    it('stores only a hash of the number, and is closed to signed-in members', async () => {
      await service.requestCode(PHONE);
      const { rows } = await testDb.client.query('SELECT * FROM otp_request_limits');
      expect(rows).toHaveLength(1);
      expect(rows[0]?.phone_hash).toBe(hasher.phoneHash(PHONE));
      expect(JSON.stringify(rows)).not.toContain('7700900123');

      const member = await insertUser(testDb.client, 'otp-limit-member');
      const pool = new pg.Pool({ connectionString: testDb.url, max: 1 });
      try {
        await expect(
          withUser(pool, member, (client) => client.query('SELECT * FROM otp_request_limits')),
        ).rejects.toThrow(/permission denied/);
        await expect(
          withUser(pool, member, (client) => client.query('DELETE FROM otp_request_limits')),
        ).rejects.toThrow(/permission denied/);
      } finally {
        await pool.end();
      }
    });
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

describe.skipIf(!adminUrl)('OtpService.verifyCode', () => {
  const hasher = new AuthHasher(randomBytes(32).toString('base64'), 'test');
  let testDb: TestDatabase;
  let sms: MockSmsProvider;
  let now = NOW;
  let service: OtpService;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  });

  afterAll(async () => {
    await testDb.drop();
  });

  beforeEach(async () => {
    await testDb.client.query('TRUNCATE otp_challenges, otp_request_limits');
    sms = new MockSmsProvider();
    now = NOW;
    service = new OtpService(testDb.client, hasher, sms, () => now);
  });

  const codeSentTo = (phone: string): string =>
    (/\b(\d{6})\b/.exec(sms.lastTo(phone)?.body ?? '') as RegExpExecArray)[1] as string;
  const wrongCodeFor = (code: string): string => (code === '000000' ? '000001' : '000000');

  it('accepts the code that was sent and returns the phone hash', async () => {
    await service.requestCode(PHONE);

    const result = await service.verifyCode(PHONE, codeSentTo(PHONE));

    expect(result).toEqual({ verified: true, phoneHash: hasher.phoneHash(PHONE) });
  });

  it('cannot use the same code twice', async () => {
    await service.requestCode(PHONE);
    const code = codeSentTo(PHONE);

    expect((await service.verifyCode(PHONE, code)).verified).toBe(true);
    expect((await service.verifyCode(PHONE, code)).verified).toBe(false);
  });

  it('only lets one of two simultaneous requests use a code', async () => {
    await service.requestCode(PHONE);
    const code = codeSentTo(PHONE);

    const results = await Promise.all([
      service.verifyCode(PHONE, code),
      service.verifyCode(PHONE, code),
    ]);

    expect(results.filter((result) => result.verified)).toHaveLength(1);
  });

  it('rejects a wrong code and counts the attempt', async () => {
    await service.requestCode(PHONE);
    const code = codeSentTo(PHONE);

    expect((await service.verifyCode(PHONE, wrongCodeFor(code))).verified).toBe(false);
    const { rows } = await testDb.client.query('SELECT attempts, closed_at FROM otp_challenges');
    expect(rows[0]?.attempts).toBe(1);
    expect(rows[0]?.closed_at).toBeNull();
    expect((await service.verifyCode(PHONE, code)).verified).toBe(true);
  });

  it('locks the code after too many wrong attempts, even for the right code', async () => {
    await service.requestCode(PHONE);
    const code = codeSentTo(PHONE);

    for (let attempt = 0; attempt < OTP_MAX_ATTEMPTS; attempt += 1) {
      expect((await service.verifyCode(PHONE, wrongCodeFor(code))).verified).toBe(false);
    }

    expect((await service.verifyCode(PHONE, code)).verified).toBe(false);
    const { rows } = await testDb.client.query('SELECT attempts, closed_at FROM otp_challenges');
    expect(rows[0]?.attempts).toBe(OTP_MAX_ATTEMPTS);
    expect(rows[0]?.closed_at).not.toBeNull();
  });

  it('rejects an expired code, and accepts it up to the last second', async () => {
    await service.requestCode(PHONE);
    const code = codeSentTo(PHONE);

    now = new Date(NOW.getTime() + OTP_TTL_SECONDS * 1000);
    expect((await service.verifyCode(PHONE, code)).verified).toBe(false);
    now = new Date(NOW.getTime() + OTP_TTL_SECONDS * 1000 - 1000);
    expect((await service.verifyCode(PHONE, code)).verified).toBe(true);
  });

  it('rejects an older code once a newer one has been sent', async () => {
    await service.requestCode(PHONE);
    const oldCode = codeSentTo(PHONE);
    now = new Date(NOW.getTime() + 1000);
    await service.requestCode(PHONE);
    const newCode = codeSentTo(PHONE);

    if (oldCode !== newCode) {
      expect((await service.verifyCode(PHONE, oldCode)).verified).toBe(false);
    }
    expect((await service.verifyCode(PHONE, newCode)).verified).toBe(true);
  });

  it('does not accept a code sent to a different number', async () => {
    await service.requestCode(PHONE);

    expect((await service.verifyCode('+447700900125', codeSentTo(PHONE))).verified).toBe(false);
  });

  it('answers the same way when nothing was ever requested', async () => {
    expect(await service.verifyCode(PHONE, '123456')).toEqual({ verified: false });
  });

  describe('with parallel requests', () => {
    let pool: pg.Pool;
    let parallel: OtpService;

    beforeEach(() => {
      pool = new pg.Pool({ connectionString: testDb.url, max: 10 });
      parallel = new OtpService(pool, hasher, sms, () => now);
    });

    afterEach(async () => {
      await pool.end();
    });

    // Holds the row lock while the requests queue up behind it, so they really do overlap.
    const runWhileRowLocked = async <T>(requests: () => Promise<T>[]): Promise<T[]> => {
      const locker = await pool.connect();
      try {
        await locker.query('BEGIN');
        await locker.query('SELECT id FROM otp_challenges FOR UPDATE');
        const pending = Promise.all(requests());
        await new Promise((resolve) => setTimeout(resolve, 300));
        await locker.query('COMMIT');
        return await pending;
      } finally {
        locker.release();
      }
    };

    it('lets only one of many overlapping correct submissions in', async () => {
      await parallel.requestCode(PHONE);
      const code = codeSentTo(PHONE);

      const results = await runWhileRowLocked(() =>
        Array.from({ length: 8 }, () => parallel.verifyCode(PHONE, code)),
      );

      expect(results.filter((result) => result.verified)).toHaveLength(1);
    });

    it('does not allow more guesses than the limit when guesses overlap', async () => {
      await parallel.requestCode(PHONE);
      const wrong = wrongCodeFor(codeSentTo(PHONE));

      await runWhileRowLocked(() =>
        Array.from({ length: 8 }, () => parallel.verifyCode(PHONE, wrong)),
      );

      const { rows } = await testDb.client.query('SELECT attempts FROM otp_challenges');
      expect(rows[0]?.attempts).toBe(OTP_MAX_ATTEMPTS);
    });
  });

  it('accepts the right code on the last allowed attempt', async () => {
    await service.requestCode(PHONE);
    const code = codeSentTo(PHONE);
    for (let attempt = 0; attempt < OTP_MAX_ATTEMPTS - 1; attempt += 1) {
      await service.verifyCode(PHONE, wrongCodeFor(code));
    }

    expect((await service.verifyCode(PHONE, code)).verified).toBe(true);
    expect((await service.verifyCode(PHONE, code)).verified).toBe(false);
  });

  it('never stores the number or the code in plain text', async () => {
    await service.requestCode(PHONE);
    const code = codeSentTo(PHONE);
    await service.verifyCode(PHONE, code);

    const { rows } = await testDb.client.query('SELECT * FROM otp_challenges');
    const stored = JSON.stringify(rows);
    expect(stored).not.toContain('7700900123');
    expect(stored).not.toContain(code);
  });
});
