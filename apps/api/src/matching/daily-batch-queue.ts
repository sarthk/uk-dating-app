import { Queue, Worker } from 'bullmq';

export const DAILY_BATCH_QUEUE = Symbol('DAILY_BATCH_QUEUE');

// Runs once a day; receives the batch date (YYYY-MM-DD, UK date) to build.
export type DailyBatchRun = (batchDate: string) => Promise<unknown>;

export interface DailyBatchQueue {
  start(run: DailyBatchRun): Promise<void>;
  stop(): Promise<void>;
}

// The UK calendar date, so a member's "today" matches what they see on their phone.
export function ukBatchDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(now);
}

// Used in dev and tests: nothing runs by itself, a test calls `fire`.
export class InMemoryDailyBatchQueue implements DailyBatchQueue {
  private run: DailyBatchRun | undefined;

  async start(run: DailyBatchRun): Promise<void> {
    this.run = run;
  }

  async stop(): Promise<void> {
    this.run = undefined;
  }

  async fire(now: Date = new Date()): Promise<void> {
    if (!this.run) {
      throw new Error('The daily batch queue has not been started.');
    }
    await this.run(ukBatchDate(now));
  }
}

export function parseRedisUrl(redisUrl: string) {
  const url = new URL(redisUrl);
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 6379,
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
  };
}

const QUEUE_NAME = 'daily-batch';
const SCHEDULER_ID = 'daily-batch-every-morning';
// 04:00 UK time: after overnight verifications and profile edits, before members wake up.
const DAILY_AT_FOUR = '0 4 * * *';

export class BullDailyBatchQueue implements DailyBatchQueue {
  private queue: Queue | undefined;
  private worker: Worker | undefined;

  constructor(private readonly redisUrl: string) {}

  async start(run: DailyBatchRun): Promise<void> {
    const connection = parseRedisUrl(this.redisUrl);
    this.queue = new Queue(QUEUE_NAME, { connection });
    // Re-registering the same scheduler id updates it, so every API instance can call this.
    await this.queue.upsertJobScheduler(
      SCHEDULER_ID,
      { pattern: DAILY_AT_FOUR, tz: 'Europe/London' },
      { name: 'build-daily-batches' },
    );
    // The job only carries the date, never member data. A failed run is retried by hand or the
    // next morning; running twice is safe because the first batch of the day wins.
    this.worker = new Worker(QUEUE_NAME, async () => run(ukBatchDate(new Date())), { connection });
  }

  async stop(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
  }
}

// Redis is a vendor-style dependency: dev and tests use the in-memory queue; production must
// have a Redis URL.
export function createDailyBatchQueue(env: {
  NODE_ENV?: string;
  REDIS_URL?: string;
}): DailyBatchQueue {
  if (env.REDIS_URL) {
    return new BullDailyBatchQueue(env.REDIS_URL);
  }
  if (env.NODE_ENV === 'production') {
    throw new Error('REDIS_URL is required in production for the daily batch job.');
  }
  return new InMemoryDailyBatchQueue();
}
