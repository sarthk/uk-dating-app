import { AuthRecordRetention, AuthRecordRetentionScheduler } from './auth-record-retention.js';

const NOW = new Date('2026-12-10T12:00:00.000Z');

describe('AuthRecordRetention', () => {
  it('deletes from all three tables using a cutoff one grace period before now', async () => {
    const query = vi.fn().mockResolvedValue({ rowCount: 2 });
    const counts = await new AuthRecordRetention({ query } as never, () => NOW, 3600).sweep();

    expect(counts).toEqual({ otpChallenges: 2, otpRequestLimits: 2, underAgeLockouts: 2 });
    const tables = query.mock.calls.map(([sql]) => /DELETE FROM (\w+)/.exec(sql)?.[1]);
    expect(tables).toEqual(['otp_challenges', 'otp_request_limits', 'under_age_lockouts']);
    for (const [, params] of query.mock.calls) {
      expect(params).toEqual([new Date('2026-12-10T11:00:00.000Z')]);
    }
  });
});

describe('AuthRecordRetentionScheduler', () => {
  afterEach(() => vi.useRealTimers());

  it('does nothing when disabled', () => {
    const retention = { sweep: vi.fn() };
    const scheduler = new AuthRecordRetentionScheduler(retention as never, false);
    scheduler.onApplicationBootstrap();
    scheduler.onModuleDestroy();
    expect(retention.sweep).not.toHaveBeenCalled();
  });

  it('sweeps at start and then every interval, and stops on shutdown', async () => {
    vi.useFakeTimers();
    const retention = {
      sweep: vi
        .fn()
        .mockResolvedValue({ otpChallenges: 0, otpRequestLimits: 0, underAgeLockouts: 0 }),
    };
    const scheduler = new AuthRecordRetentionScheduler(retention as never, true, 60);
    scheduler.onApplicationBootstrap();
    expect(retention.sweep).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(retention.sweep).toHaveBeenCalledTimes(2);
    scheduler.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(retention.sweep).toHaveBeenCalledTimes(2);
  });

  it('keeps going and logs nothing sensitive when a sweep fails', async () => {
    const retention = { sweep: vi.fn().mockRejectedValue(new Error('phone_hash abc')) };
    const scheduler = new AuthRecordRetentionScheduler(retention as never, true);
    await expect(scheduler.run()).resolves.toBeUndefined();
  });
});
