import { MockSmsProvider } from './mock-sms-provider.js';
import { createSmsProvider } from './sms-provider.js';

describe('createSmsProvider', () => {
  it('uses the mock in development and tests', () => {
    expect(createSmsProvider('development')).toBeInstanceOf(MockSmsProvider);
    expect(createSmsProvider('test')).toBeInstanceOf(MockSmsProvider);
    expect(createSmsProvider(undefined)).toBeInstanceOf(MockSmsProvider);
  });

  it('refuses to start in production until a real provider is configured', () => {
    expect(() => createSmsProvider('production')).toThrow(/No SMS provider/);
  });
});
