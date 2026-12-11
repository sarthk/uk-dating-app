import { describe, expect, it, vi } from 'vitest';
import {
  BullDailyBatchQueue,
  createDailyBatchQueue,
  InMemoryDailyBatchQueue,
  parseRedisUrl,
  ukBatchDate,
} from './daily-batch-queue.js';

describe('ukBatchDate', () => {
  it('uses the UK date, not the UTC date', () => {
    // 23:30 UTC on 1 July is 00:30 on 2 July in the UK (BST).
    expect(ukBatchDate(new Date('2026-07-01T23:30:00Z'))).toBe('2026-07-02');
    // In winter the UK is on UTC.
    expect(ukBatchDate(new Date('2026-12-01T23:30:00Z'))).toBe('2026-12-01');
  });
});

describe('InMemoryDailyBatchQueue', () => {
  it('runs the builder with the UK date when fired', async () => {
    const queue = new InMemoryDailyBatchQueue();
    const run = vi.fn().mockResolvedValue(3);
    await queue.start(run);
    await queue.fire(new Date('2026-12-11T04:00:00Z'));
    expect(run).toHaveBeenCalledWith('2026-12-11');
  });

  it('refuses to fire before it is started or after it is stopped', async () => {
    const queue = new InMemoryDailyBatchQueue();
    await expect(queue.fire()).rejects.toThrow('not been started');
    await queue.start(vi.fn());
    await queue.stop();
    await expect(queue.fire()).rejects.toThrow('not been started');
  });
});

describe('createDailyBatchQueue', () => {
  it('uses the in-memory queue without a Redis URL outside production', () => {
    expect(createDailyBatchQueue({ NODE_ENV: 'test' })).toBeInstanceOf(InMemoryDailyBatchQueue);
  });

  it('uses BullMQ when a Redis URL is set', () => {
    expect(
      createDailyBatchQueue({ NODE_ENV: 'production', REDIS_URL: 'redis://localhost:6379' }),
    ).toBeInstanceOf(BullDailyBatchQueue);
  });

  it('refuses production without a Redis URL', () => {
    expect(() => createDailyBatchQueue({ NODE_ENV: 'production' })).toThrow('REDIS_URL');
  });
});

describe('parseRedisUrl', () => {
  it('reads host, port and password, and uses TLS for rediss', () => {
    expect(parseRedisUrl('rediss://default:p%40ss@cache.example:6380')).toEqual({
      host: 'cache.example',
      port: 6380,
      username: 'default',
      password: 'p@ss',
      tls: {},
    });
    expect(parseRedisUrl('redis://localhost')).toEqual({
      host: 'localhost',
      port: 6379,
      username: undefined,
      password: undefined,
    });
  });
});
