import { describe, expect, it } from 'vitest';
import { buildHealthStatus } from './health.js';

describe('buildHealthStatus', () => {
  it('reports ok for the named service with an ISO timestamp', () => {
    const now = new Date('2026-12-10T09:00:00.000Z');

    expect(buildHealthStatus('api', now)).toEqual({
      status: 'ok',
      service: 'api',
      timestamp: '2026-12-10T09:00:00.000Z',
    });
  });
});
