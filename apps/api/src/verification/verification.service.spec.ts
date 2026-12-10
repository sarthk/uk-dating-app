import { MockVerificationProvider } from './mock-verification-provider.js';
import { MAX_SESSIONS_PER_HOUR, VerificationService } from './verification.service.js';

type Rows = Record<string, unknown>[];

function setup(options: { status?: string | null; started?: number; oldest?: Date | null } = {}) {
  const { status = 'pending', started = 0, oldest = null } = options;
  const query = vi.fn().mockImplementation((text: string): Promise<{ rows: Rows }> => {
    if (text.includes('FROM users')) {
      return Promise.resolve({ rows: status === null ? [] : [{ status }] });
    }
    if (text.includes('FROM verifications'))
      return Promise.resolve({ rows: [{ started, oldest }] });
    return Promise.resolve({ rows: [] });
  });
  const provider = new MockVerificationProvider();
  return { query, provider, service: new VerificationService({ query }, provider) };
}

const inserts = (query: ReturnType<typeof setup>['query']) =>
  query.mock.calls.filter(([text]) => String(text).startsWith('INSERT'));

describe('VerificationService.startSession', () => {
  it('starts a session and records it with no result yet', async () => {
    const { service, query } = setup();
    const result = await service.startSession('user-1');
    expect(result).toMatchObject({ outcome: 'started', expiresInSeconds: 900 });
    expect(inserts(query)).toHaveLength(1);
    const values = inserts(query)[0]?.[1] as unknown[];
    expect(values[1]).toBe('user-1');
    expect(values[2]).toBe('face_check');
    expect(String(values[3])).toMatch(/^mock-/);
  });

  it('passes the vendor our own row id as the reference, never anything personal', async () => {
    const { service, query } = setup();
    const result = await service.startSession('user-1');
    const rowId = (inserts(query)[0]?.[1] as unknown[])[0] as string;
    expect(result.outcome === 'started' && result.sessionUrl).toContain(`ref=${rowId}`);
  });

  it('refuses someone who is already verified and calls no vendor', async () => {
    const { service, query } = setup({ status: 'verified' });
    await expect(service.startSession('user-1')).resolves.toEqual({ outcome: 'already_verified' });
    expect(inserts(query)).toHaveLength(0);
  });

  it('reports a member who no longer exists', async () => {
    const { service } = setup({ status: null });
    await expect(service.startSession('gone')).resolves.toEqual({ outcome: 'no_such_member' });
  });

  it('allows a new session below the hourly cap', async () => {
    const { service } = setup({ started: MAX_SESSIONS_PER_HOUR - 1 });
    await expect(service.startSession('user-1')).resolves.toMatchObject({ outcome: 'started' });
  });

  it('refuses at the cap, says how long to wait, and stores nothing', async () => {
    const oldest = new Date(Date.now() - 50 * 60 * 1000);
    const { service, query } = setup({ started: MAX_SESSIONS_PER_HOUR, oldest });
    const result = await service.startSession('user-1');
    expect(result.outcome).toBe('rate_limited');
    const wait = result.outcome === 'rate_limited' ? result.retryAfterSeconds : 0;
    expect(wait).toBeGreaterThan(9 * 60);
    expect(wait).toBeLessThanOrEqual(10 * 60);
    expect(inserts(query)).toHaveLength(0);
  });

  it('stores nothing when the vendor fails', async () => {
    const { service, query, provider } = setup();
    provider.failNext(true);
    await expect(service.startSession('user-1')).rejects.toThrow();
    expect(inserts(query)).toHaveLength(0);
  });
});
