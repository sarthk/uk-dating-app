import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { AuthHasher } from '../src/auth/auth-hasher.js';
import { OTP_MAX_ATTEMPTS, OTP_TTL_SECONDS, OtpService } from '../src/auth/otp.service.js';
import { MockSmsProvider } from '../src/auth/sms/mock-sms-provider.js';
import { adminUrl, createTestDatabase, type TestDatabase } from './helpers/test-database.js';

const PHONE = '+447700900123';
const OTHER_PHONE = '+447700900124';
const START = new Date('2026-12-10T09:00:00.000Z');

describe.skipIf(!adminUrl)('OtpService.verifyCode', () => {
  const hasher = new AuthHasher(randomBytes(32).toString('base64'), 'test');
  let testDb: TestDatabase;
  let sms: MockSmsProvider;
  let clock: Date;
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
    clock = START;
    service = new OtpService(testDb.client, hasher, sms, () => clock);
  });

  const codeSentTo = (phone: string): string => {
    const match = /\b(\d{6})\b/.exec(sms.lastTo(phone)?.body ?? '');
    return match?.[1] as string;
  };

  const wrongCodeFor = (phone: string): string =>
    codeSentTo(phone) === '000000' ? '000001' : '000000';

  it('accepts the code that was sent', async () => {
    await service.requestCode(PHONE);
    await expect(service.verifyCode(PHONE, codeSentTo(PHONE))).resolves.toBe(true);
  });

  it('rejects a wrong code and a code for a different number', async () => {
    await service.requestCode(PHONE);
    await service.requestCode(OTHER_PHONE);

    await expect(service.verifyCode(PHONE, wrongCodeFor(PHONE))).resolves.toBe(false);
    await expect(service.verifyCode(PHONE, codeSentTo(OTHER_PHONE))).resolves.toBe(
      codeSentTo(OTHER_PHONE) === codeSentTo(PHONE),
    );
  });

  it('rejects a number that never asked for a code', async () => {
    await expect(service.verifyCode(PHONE, '123456')).resolves.toBe(false);
  });

  it('rejects malformed codes without throwing', async () => {
    await service.requestCode(PHONE);
    for (const bad of ['', '12345', '1234567', 'abcdef', ' 123456', '12345\u0000']) {
      await expect(service.verifyCode(PHONE, bad)).resolves.toBe(false);
    }
  });

  it('can be used only once', async () => {
    await service.requestCode(PHONE);
    const code = codeSentTo(PHONE);

    await expect(service.verifyCode(PHONE, code)).resolves.toBe(true);
    await expect(service.verifyCode(PHONE, code)).resolves.toBe(false);
  });

  it('expires after ten minutes', async () => {
    await service.requestCode(PHONE);
    const code = codeSentTo(PHONE);

    clock = new Date(START.getTime() + OTP_TTL_SECONDS * 1000 - 1000);
    await expect(service.verifyCode(PHONE, code)).resolves.toBe(true);

    await service.requestCode(PHONE);
    const secondCode = codeSentTo(PHONE);
    clock = new Date(clock.getTime() + OTP_TTL_SECONDS * 1000);
    await expect(service.verifyCode(PHONE, secondCode)).resolves.toBe(false);
  });

  it('stops a code being replaced by an older one: only the newest code works', async () => {
    await service.requestCode(PHONE);
    const first = codeSentTo(PHONE);
    await service.requestCode(PHONE);
    const second = codeSentTo(PHONE);

    if (first !== second) {
      await expect(service.verifyCode(PHONE, first)).resolves.toBe(false);
    }
    await expect(service.verifyCode(PHONE, second)).resolves.toBe(true);
  });

  it('locks a code after too many wrong guesses, even for the right code', async () => {
    await service.requestCode(PHONE);
    const code = codeSentTo(PHONE);

    for (let guess = 0; guess < OTP_MAX_ATTEMPTS; guess += 1) {
      await expect(service.verifyCode(PHONE, wrongCodeFor(PHONE))).resolves.toBe(false);
    }
    await expect(service.verifyCode(PHONE, code)).resolves.toBe(false);

    const { rows } = await testDb.client.query('SELECT attempts, closed_at FROM otp_challenges');
    expect(rows[0]?.attempts).toBe(OTP_MAX_ATTEMPTS);
    expect(rows[0]?.closed_at).toBeNull();
  });

  it('allows the right code on the last permitted attempt', async () => {
    await service.requestCode(PHONE);
    const code = codeSentTo(PHONE);

    for (let guess = 0; guess < OTP_MAX_ATTEMPTS - 1; guess += 1) {
      await service.verifyCode(PHONE, wrongCodeFor(PHONE));
    }
    await expect(service.verifyCode(PHONE, code)).resolves.toBe(true);
  });

  it('gives a fresh code a fresh set of attempts', async () => {
    await service.requestCode(PHONE);
    for (let guess = 0; guess < OTP_MAX_ATTEMPTS; guess += 1) {
      await service.verifyCode(PHONE, wrongCodeFor(PHONE));
    }

    await service.requestCode(PHONE);
    await expect(service.verifyCode(PHONE, codeSentTo(PHONE))).resolves.toBe(true);
  });

  it("does not let one number's wrong guesses lock another number", async () => {
    await service.requestCode(PHONE);
    await service.requestCode(OTHER_PHONE);
    for (let guess = 0; guess < OTP_MAX_ATTEMPTS + 2; guess += 1) {
      await service.verifyCode(PHONE, wrongCodeFor(PHONE));
    }

    await expect(service.verifyCode(OTHER_PHONE, codeSentTo(OTHER_PHONE))).resolves.toBe(true);
  });

  describe('with parallel requests', () => {
    let pool: pg.Pool;
    let parallel: OtpService;

    beforeEach(() => {
      pool = new pg.Pool({ connectionString: testDb.url, max: 10 });
      parallel = new OtpService(pool, hasher, sms, () => clock);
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

      expect(results.filter(Boolean)).toHaveLength(1);
    });

    it('does not allow more guesses than the limit when guesses overlap', async () => {
      await parallel.requestCode(PHONE);
      const wrong = wrongCodeFor(PHONE);

      await runWhileRowLocked(() =>
        Array.from({ length: 8 }, () => parallel.verifyCode(PHONE, wrong)),
      );

      const { rows } = await testDb.client.query('SELECT attempts FROM otp_challenges');
      expect(rows[0]?.attempts).toBe(OTP_MAX_ATTEMPTS);
    });
  });

  it('never writes the number or the code anywhere new', async () => {
    await service.requestCode(PHONE);
    const code = codeSentTo(PHONE);
    await service.verifyCode(PHONE, code);

    const { rows } = await testDb.client.query('SELECT * FROM otp_challenges');
    const stored = JSON.stringify(rows);
    expect(stored).not.toContain('7700900123');
    expect(stored).not.toContain(code);
  });
});
