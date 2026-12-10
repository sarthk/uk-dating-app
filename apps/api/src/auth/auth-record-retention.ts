import { Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { Queryable } from '../database/special-category.js';

// UK GDPR storage limitation: sign-in records hold a keyed phone hash (pseudonymous personal data),
// and an under-18 lockout also says what was declared, so they are deleted once they can no longer
// affect anything. The grace period is only there so a clock difference between instances never
// removes a row that is still in force.
export const AUTH_RECORD_GRACE_SECONDS = 86_400;
export const AUTH_RECORD_SWEEP_INTERVAL_SECONDS = 3_600;

export interface AuthRetentionCounts {
  otpChallenges: number;
  otpRequestLimits: number;
  underAgeLockouts: number;
}

export class AuthRecordRetention {
  constructor(
    private readonly db: Queryable,
    private readonly now: () => Date = () => new Date(),
    private readonly graceSeconds: number = AUTH_RECORD_GRACE_SECONDS,
  ) {}

  // Deletes only rows that have been useless for at least the grace period. A request-limit row
  // counts as useless once its longer (daily) window is over, because an expired window starts
  // again from one request, exactly as a missing row does. Returns counts only, never hashes.
  async sweep(): Promise<AuthRetentionCounts> {
    const cutoff = new Date(this.now().getTime() - this.graceSeconds * 1000);

    const challenges = await this.db.query(
      'DELETE FROM otp_challenges WHERE expires_at < $1::timestamptz OR closed_at < $1::timestamptz',
      [cutoff],
    );
    // 86400 is OTP_DAILY_WINDOW_SECONDS; the short window is always shorter than the daily one.
    const limits = await this.db.query(
      `DELETE FROM otp_request_limits
       WHERE day_window_start + make_interval(secs => 86400) < $1::timestamptz`,
      [cutoff],
    );
    const lockouts = await this.db.query(
      'DELETE FROM under_age_lockouts WHERE locked_until < $1::timestamptz',
      [cutoff],
    );

    return {
      otpChallenges: challenges.rowCount ?? 0,
      otpRequestLimits: limits.rowCount ?? 0,
      underAgeLockouts: lockouts.rowCount ?? 0,
    };
  }
}

// Runs the sweep once an hour while the API is up (not under test). A failed sweep is logged
// without any data and tried again next hour.
export class AuthRecordRetentionScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AuthRecordRetentionScheduler.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly retention: AuthRecordRetention,
    private readonly enabled: boolean,
    private readonly intervalSeconds: number = AUTH_RECORD_SWEEP_INTERVAL_SECONDS,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.enabled) return;
    void this.run();
    this.timer = setInterval(() => void this.run(), this.intervalSeconds * 1000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  async run(): Promise<void> {
    try {
      const counts = await this.retention.sweep();
      this.logger.log(
        `Expired sign-in records deleted: ${counts.otpChallenges} codes, ${counts.otpRequestLimits} request counters, ${counts.underAgeLockouts} lockouts.`,
      );
    } catch {
      this.logger.error('Deleting expired sign-in records failed; will retry at the next sweep.');
    }
  }
}
