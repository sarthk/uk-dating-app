import { CONSENT_WORDING_VERSION } from '@uk-dating-app/shared';
import { ConsentService } from './consent.service.js';

type Rows = Record<string, unknown>[];

function setup(options: { member?: boolean; given?: string[] } = {}) {
  const { member = true, given = [] } = options;
  const query = vi.fn().mockImplementation((text: string): Promise<{ rows: Rows }> => {
    if (text.startsWith('SELECT 1 FROM users')) {
      return Promise.resolve({ rows: member ? [{ '?column?': 1 }] : [] });
    }
    if (text.includes('SELECT kind FROM member_consents')) {
      return Promise.resolve({ rows: given.map((kind) => ({ kind })) });
    }
    return Promise.resolve({ rows: [] });
  });
  const release = vi.fn();
  const connect = vi.fn().mockResolvedValue({ query, release });
  return { query, connect, release, service: new ConsentService({ query, connect } as never) };
}

const statements = (query: ReturnType<typeof setup>['query'], start: string) =>
  query.mock.calls.filter(([text]) => String(text).trimStart().startsWith(start));

describe('ConsentService.current', () => {
  it('is false for every kind when nothing has been recorded: never pre-set', async () => {
    const { service } = setup();
    await expect(service.current('user-1')).resolves.toEqual({
      wordingVersion: CONSENT_WORDING_VERSION,
      gender: false,
      orientation: false,
      face_check: false,
    });
  });

  it('reports only the kinds with a current consent', async () => {
    const { service } = setup({ given: ['face_check'] });
    await expect(service.hasConsent('user-1', 'face_check')).resolves.toBe(true);
    await expect(service.hasConsent('user-1', 'gender')).resolves.toBe(false);
  });

  it('only counts consent under the current wording', async () => {
    const { service, query } = setup();
    await service.current('user-1');
    expect(query.mock.calls[0]?.[1]).toEqual(['user-1', CONSENT_WORDING_VERSION]);
  });
});

describe('ConsentService.save', () => {
  const choices = { gender: true, orientation: false, face_check: true };

  it('records a consent for each kind that is switched on, with the wording version', async () => {
    const { service, query } = setup();
    const result = await service.save('user-1', choices, CONSENT_WORDING_VERSION);
    expect(result.outcome).toBe('saved');
    const inserts = statements(query, 'INSERT');
    expect(inserts.map(([, values]) => (values as string[])[1])).toEqual(['gender', 'face_check']);
    expect(inserts.every(([, values]) => (values as string[])[2] === CONSENT_WORDING_VERSION)).toBe(
      true,
    );
  });

  it('withdraws a kind that is switched off, without inserting anything for it', async () => {
    const { service, query } = setup();
    await service.save('user-1', choices, CONSENT_WORDING_VERSION);
    const orientationClose = statements(query, 'UPDATE').find(
      ([, values]) => (values as unknown[])[1] === 'orientation',
    );
    expect(orientationClose?.[1]).toEqual([
      'user-1',
      'orientation',
      false,
      CONSENT_WORDING_VERSION,
    ]);
    expect(
      statements(query, 'INSERT').some(([, values]) => (values as string[])[1] === 'orientation'),
    ).toBe(false);
  });

  it('refuses wording the member did not see and changes nothing', async () => {
    const { service, query, connect } = setup();
    await expect(service.save('user-1', choices, 'old')).resolves.toEqual({
      outcome: 'stale_wording',
    });
    expect(query).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it('records nothing for a member who does not exist', async () => {
    const { service, query } = setup({ member: false });
    await expect(service.save('gone', choices, CONSENT_WORDING_VERSION)).resolves.toEqual({
      outcome: 'no_such_member',
    });
    expect(statements(query, 'INSERT')).toHaveLength(0);
    expect(statements(query, 'UPDATE')).toHaveLength(0);
  });

  it('takes the member lock first and does everything in one transaction', async () => {
    const { service, query, release } = setup();
    await service.save('user-1', choices, CONSENT_WORDING_VERSION);
    const texts = query.mock.calls.map(([text]) => String(text).trim());
    expect(texts[0]).toBe('BEGIN');
    expect(texts[1]).toContain('pg_advisory_xact_lock');
    expect(texts.at(-1)).toBe('COMMIT');
    expect(release).toHaveBeenCalledOnce();
  });

  it('rolls back and releases the connection if a statement fails', async () => {
    const { service, query, release } = setup();
    query.mockImplementation((text: string) =>
      text.startsWith('UPDATE member_consents')
        ? Promise.reject(new Error('boom'))
        : Promise.resolve({ rows: [{}] }),
    );
    await expect(service.save('user-1', choices, CONSENT_WORDING_VERSION)).rejects.toThrow('boom');
    expect(query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK');
    expect(release).toHaveBeenCalledOnce();
  });

  it('deletes stored values only for kinds that have a private column', async () => {
    const { service, query } = setup();
    await service.save(
      'user-1',
      { gender: false, orientation: false, face_check: false },
      CONSENT_WORDING_VERSION,
    );
    const wiped = statements(query, 'UPDATE profile_private').map(([text]) => String(text));
    expect(wiped).toHaveLength(2);
    expect(wiped.some((text) => text.includes('gender_encrypted'))).toBe(true);
    expect(wiped.some((text) => text.includes('orientation_encrypted'))).toBe(true);
  });
});
