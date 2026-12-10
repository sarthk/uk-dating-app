import { createVerificationProvider } from './verification-provider.js';

describe('createVerificationProvider', () => {
  it('gives the mock outside production', async () => {
    const provider = createVerificationProvider('test');
    const session = await provider.createSession({ reference: 'abc' });
    expect(session.vendorRef).toMatch(/^mock-/);
    expect(session.sessionUrl).toContain('.invalid/');
  });

  it('refuses to start in production without a real vendor', () => {
    expect(() => createVerificationProvider('production')).toThrow(/production/);
  });
});
