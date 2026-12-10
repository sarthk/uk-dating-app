import { MockAgeAssuranceProvider } from './age-assurance/mock-age-assurance-provider.js';
import type { Queryable } from '../database/special-category.js';
import { SignupService } from './signup.service.js';

const yearsAgo = (years: number, daysOffset = 0): string => {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  date.setUTCDate(date.getUTCDate() + daysOffset);
  return date.toISOString().slice(0, 10);
};

function setup(options: { users?: { id: string }[]; locked?: boolean } = {}) {
  const users = options.users ?? [{ id: 'user-1' }];
  const query = vi.fn((sql: string, _values?: unknown[]) => {
    if (sql.includes('FROM under_age_lockouts')) {
      return Promise.resolve({ rows: options.locked ? [{ '?column?': 1 }] : [] });
    }
    if (sql.includes('INTO users')) return Promise.resolve({ rows: users });
    return Promise.resolve({ rows: [] });
  });
  const provider = new MockAgeAssuranceProvider();
  return {
    query,
    provider,
    service: new SignupService({ query } as unknown as Queryable, provider, 30),
  };
}

const sqlOf = (query: ReturnType<typeof setup>['query']): string[] =>
  query.mock.calls.map(([sql]) => sql);
const wroteLockout = (query: ReturnType<typeof setup>['query']): boolean =>
  sqlOf(query).some((sql) => sql.includes('INSERT INTO under_age_lockouts'));
const createdUser = (query: ReturnType<typeof setup>['query']): boolean =>
  sqlOf(query).some((sql) => sql.includes('INTO users'));

describe('SignupService', () => {
  it('creates a member for an adult', async () => {
    const { service, query } = setup();
    await expect(service.signUp('hash', yearsAgo(30))).resolves.toEqual({
      outcome: 'created',
      userId: 'user-1',
    });
    const insert = query.mock.calls.find(([sql]) => sql.includes('INTO users'));
    expect(insert?.[1]).toEqual(['hash', yearsAgo(30)]);
    expect(wroteLockout(query)).toBe(false);
  });

  it('creates no member and locks the number out for someone just under 18', async () => {
    const { service, query } = setup();
    await expect(service.signUp('hash', yearsAgo(18, 2))).resolves.toEqual({
      outcome: 'under_age',
    });
    expect(createdUser(query)).toBe(false);
    const lock = query.mock.calls.find(([sql]) => sql.includes('INSERT INTO under_age_lockouts'));
    expect(lock?.[1]).toEqual(['hash', 30]);
  });

  it('never writes the date of birth into the lockout', async () => {
    const { service, query } = setup();
    const dob = yearsAgo(15);
    await service.signUp('hash', dob);
    for (const [sql, params] of query.mock.calls) {
      if (sql.includes('under_age_lockouts')) expect(JSON.stringify(params)).not.toContain(dob);
    }
  });

  it('refuses a locked-out number even with an adult date of birth, and asks nothing else', async () => {
    const { service, query, provider } = setup({ locked: true });
    const assess = vi.spyOn(provider, 'assess');
    await expect(service.signUp('hash', yearsAgo(40))).resolves.toEqual({ outcome: 'locked_out' });
    expect(assess).not.toHaveBeenCalled();
    expect(createdUser(query)).toBe(false);
    expect(wroteLockout(query)).toBe(false);
  });

  it('creates no member and no lockout when the provider cannot confirm the age', async () => {
    const { service, query, provider } = setup();
    provider.respondWith('unconfirmed');
    await expect(service.signUp('hash', yearsAgo(30))).resolves.toEqual({
      outcome: 'unconfirmed',
    });
    expect(createdUser(query)).toBe(false);
    expect(wroteLockout(query)).toBe(false);
  });

  it('creates no member and locks the number out when the provider says under age', async () => {
    const { service, query, provider } = setup();
    provider.respondWith('under_age');
    await expect(service.signUp('hash', yearsAgo(30))).resolves.toEqual({ outcome: 'under_age' });
    expect(createdUser(query)).toBe(false);
    expect(wroteLockout(query)).toBe(true);
  });

  it('does not trust a provider that wrongly says adult for a child', async () => {
    const { service, query, provider } = setup();
    provider.respondWith('adult');
    await expect(service.signUp('hash', yearsAgo(12))).resolves.toEqual({ outcome: 'under_age' });
    expect(createdUser(query)).toBe(false);
    expect(wroteLockout(query)).toBe(true);
  });

  it('reports an existing member when the number already has an account', async () => {
    const { service } = setup({ users: [] });
    await expect(service.signUp('hash', yearsAgo(30))).resolves.toEqual({
      outcome: 'already_member',
    });
  });

  it('clears an old lockout marker once the number has an account', async () => {
    const { service, query } = setup();
    await service.signUp('hash', yearsAgo(30));
    expect(sqlOf(query).some((sql) => sql.startsWith('DELETE FROM under_age_lockouts'))).toBe(true);
  });
});
