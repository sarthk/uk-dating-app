import { MockAgeAssuranceProvider } from './age-assurance/mock-age-assurance-provider.js';
import { SignupService } from './signup.service.js';

const yearsAgo = (years: number, daysOffset = 0): string => {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  date.setUTCDate(date.getUTCDate() + daysOffset);
  return date.toISOString().slice(0, 10);
};

function setup(rows: { id: string }[] = [{ id: 'user-1' }]) {
  const query = vi.fn().mockResolvedValue({ rows });
  const provider = new MockAgeAssuranceProvider();
  return { query, provider, service: new SignupService({ query }, provider) };
}

describe('SignupService', () => {
  it('creates a member for an adult', async () => {
    const { service, query } = setup();
    await expect(service.signUp('hash', yearsAgo(30))).resolves.toEqual({
      outcome: 'created',
      userId: 'user-1',
    });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]?.[1]).toEqual(['hash', yearsAgo(30)]);
  });

  it('stores nothing for someone one day short of 18', async () => {
    const { service, query } = setup();
    await expect(service.signUp('hash', yearsAgo(18, 1))).resolves.toEqual({
      outcome: 'under_age',
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('stores nothing when the provider cannot confirm the age', async () => {
    const { service, query, provider } = setup();
    provider.respondWith('unconfirmed');
    await expect(service.signUp('hash', yearsAgo(30))).resolves.toEqual({
      outcome: 'unconfirmed',
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('stores nothing when the provider says under age', async () => {
    const { service, query, provider } = setup();
    provider.respondWith('under_age');
    await expect(service.signUp('hash', yearsAgo(30))).resolves.toEqual({ outcome: 'under_age' });
    expect(query).not.toHaveBeenCalled();
  });

  it('does not trust a provider that wrongly says adult for a child', async () => {
    const { service, query, provider } = setup();
    provider.respondWith('adult');
    await expect(service.signUp('hash', yearsAgo(12))).resolves.toEqual({ outcome: 'under_age' });
    expect(query).not.toHaveBeenCalled();
  });

  it('reports an existing member when the number already has an account', async () => {
    const { service } = setup([]);
    await expect(service.signUp('hash', yearsAgo(30))).resolves.toEqual({
      outcome: 'already_member',
    });
  });
});
