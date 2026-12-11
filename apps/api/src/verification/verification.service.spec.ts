import { EnvFieldKeyProvider, LOCAL_DEV_KEY } from '../crypto/field-encryption.js';
import { MockVerificationProvider } from './mock-verification-provider.js';
import { MAX_SESSIONS_PER_HOUR, VerificationService } from './verification.service.js';

type Rows = Record<string, unknown>[];

const keys = new EnvFieldKeyProvider(LOCAL_DEV_KEY, 'test');

function setup(
  options: {
    status?: string | null;
    started?: number;
    oldest?: Date | null;
    consent?: boolean;
  } = {},
) {
  const { status = 'pending', started = 0, oldest = null, consent = true } = options;
  const query = vi.fn().mockImplementation((text: string): Promise<{ rows: Rows }> => {
    if (text.includes('FROM users')) {
      return Promise.resolve({ rows: status === null ? [] : [{ status }] });
    }
    if (text.includes('FROM verifications'))
      return Promise.resolve({ rows: [{ started, oldest }] });
    return Promise.resolve({ rows: [] });
  });
  const provider = new MockVerificationProvider();
  const hasConsent = vi.fn().mockResolvedValue(consent);
  return {
    query,
    provider,
    hasConsent,
    service: new VerificationService({ query }, provider, keys, { hasConsent }),
  };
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

  it('refuses without a current face-check consent, calls no vendor and stores nothing', async () => {
    const { service, query, provider, hasConsent } = setup({ consent: false });
    const createSession = vi.spyOn(provider, 'createSession');
    await expect(service.startSession('user-1')).resolves.toEqual({ outcome: 'consent_required' });
    expect(hasConsent).toHaveBeenCalledWith('user-1', 'face_check');
    expect(createSession).not.toHaveBeenCalled();
    expect(inserts(query)).toHaveLength(0);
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

describe('VerificationService.recordResult', () => {
  const recorded = (count: number) => {
    const query = vi.fn().mockResolvedValue({ rows: [{ recorded: count }] });
    return {
      query,
      service: new VerificationService({ query }, new MockVerificationProvider(), keys, {
        hasConsent: vi.fn().mockResolvedValue(true),
      }),
    };
  };

  it('stores the result encrypted, never as plain text, in one statement', async () => {
    const { service, query } = recorded(1);
    await expect(service.recordResult('row-1', 'passed')).resolves.toBe(true);
    expect(query).toHaveBeenCalledTimes(1);
    const values = query.mock.calls[0]?.[1] as unknown[];
    expect(values[0]).toBe('row-1');
    expect(Buffer.isBuffer(values[1])).toBe(true);
    expect((values[1] as Buffer).toString('utf8')).not.toContain('passed');
    expect(values[2]).toBe('face_check');
    expect(values[3]).toBe(true);
    expect(values[4]).toBe(false);
  });

  it('marks a failed check so it is queued for review rather than verifying anyone', async () => {
    const { service, query } = recorded(1);
    await service.recordResult('row-1', 'failed');
    expect((query.mock.calls[0]?.[1] as unknown[])[3]).toBe(false);
  });

  it('treats an under-18 estimate as not passed, so it suspends and queues for review', async () => {
    const { service, query } = recorded(1);
    await service.recordResult('row-1', 'under_age');
    const values = query.mock.calls[0]?.[1] as unknown[];
    expect(values[3]).toBe(false);
    expect(values[4]).toBe(true);
    expect((values[1] as Buffer).toString('utf8')).not.toContain('under_age');
  });

  it('says nothing was recorded when the session is unknown or already has a result', async () => {
    const { service } = recorded(0);
    await expect(service.recordResult('row-1', 'passed')).resolves.toBe(false);
  });
});
