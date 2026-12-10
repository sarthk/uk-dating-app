import { MockAgeAssuranceProvider } from './mock-age-assurance-provider.js';
import { createAgeAssuranceProvider } from './age-assurance-provider.js';

const yearsAgo = (years: number, daysOffset = 0): string => {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  date.setUTCDate(date.getUTCDate() + daysOffset);
  return date.toISOString().slice(0, 10);
};

describe('MockAgeAssuranceProvider', () => {
  it('confirms an adult from the declared date of birth', async () => {
    await expect(new MockAgeAssuranceProvider().assess(yearsAgo(30))).resolves.toBe('adult');
  });

  it('reports under age for someone one day short of 18', async () => {
    await expect(new MockAgeAssuranceProvider().assess(yearsAgo(18, 2))).resolves.toBe('under_age');
  });

  it('never confirms an invalid date', async () => {
    await expect(new MockAgeAssuranceProvider().assess('2000-02-30')).resolves.toBe('under_age');
  });

  it('lets tests force an outcome and go back to the rule', async () => {
    const provider = new MockAgeAssuranceProvider();
    provider.respondWith('unconfirmed');
    await expect(provider.assess(yearsAgo(30))).resolves.toBe('unconfirmed');
    provider.respondWith(undefined);
    await expect(provider.assess(yearsAgo(30))).resolves.toBe('adult');
  });

  it('prints nothing, so dates of birth cannot reach logs', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      await new MockAgeAssuranceProvider().assess('1990-01-01');
      expect(stdout).not.toHaveBeenCalled();
      expect(stderr).not.toHaveBeenCalled();
    } finally {
      stdout.mockRestore();
      stderr.mockRestore();
    }
  });
});

describe('createAgeAssuranceProvider', () => {
  it('uses the mock in development and tests', () => {
    expect(createAgeAssuranceProvider('development')).toBeInstanceOf(MockAgeAssuranceProvider);
    expect(createAgeAssuranceProvider('test')).toBeInstanceOf(MockAgeAssuranceProvider);
    expect(createAgeAssuranceProvider(undefined)).toBeInstanceOf(MockAgeAssuranceProvider);
  });

  it('refuses to start in production until a real provider is configured', () => {
    expect(() => createAgeAssuranceProvider('production')).toThrow(/No age-assurance provider/);
  });
});
