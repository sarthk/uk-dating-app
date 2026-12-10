import { MockSmsProvider } from './mock-sms-provider.js';
import type { SmsProvider } from './sms-provider.js';

describe('MockSmsProvider', () => {
  it('records what was sent, in order', async () => {
    const provider: SmsProvider & MockSmsProvider = new MockSmsProvider();
    await provider.send('+447700900001', 'first');
    await provider.send('+447700900002', 'second');

    expect(provider.sent).toEqual([
      { to: '+447700900001', body: 'first' },
      { to: '+447700900002', body: 'second' },
    ]);
  });

  it('finds the latest message to a number', async () => {
    const provider = new MockSmsProvider();
    await provider.send('+447700900001', 'old');
    await provider.send('+447700900002', 'other');
    await provider.send('+447700900001', 'new');

    expect(provider.lastTo('+447700900001')?.body).toBe('new');
    expect(provider.lastTo('+447700900009')).toBeUndefined();
  });

  it('cannot be changed from outside through the sent list', async () => {
    const provider = new MockSmsProvider();
    await provider.send('+447700900001', 'hello');
    (provider.sent as { to: string; body: string }[]).push({ to: 'x', body: 'y' });

    expect(provider.sent).toHaveLength(1);
  });

  it('keeps only the latest 100 messages and can be cleared', async () => {
    const provider = new MockSmsProvider();
    for (let index = 0; index < 120; index += 1) {
      await provider.send('+447700900001', `message ${index}`);
    }
    expect(provider.sent).toHaveLength(100);
    expect(provider.sent[0]?.body).toBe('message 20');

    provider.clear();
    expect(provider.sent).toHaveLength(0);
  });

  it('prints nothing, so numbers and codes cannot reach logs', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      await new MockSmsProvider().send('+447700900001', 'Your code is 123456');
      expect(stdout).not.toHaveBeenCalled();
      expect(stderr).not.toHaveBeenCalled();
    } finally {
      stdout.mockRestore();
      stderr.mockRestore();
    }
  });
});
