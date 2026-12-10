import type { SmsProvider } from './sms-provider.js';

export interface SentSms {
  to: string;
  body: string;
}

const MAX_KEPT = 100;

// Keeps messages in memory so tests can read them. Deliberately prints nothing: phone numbers
// and one-time codes must never reach logs.
export class MockSmsProvider implements SmsProvider {
  private outbox: SentSms[] = [];

  send(to: string, body: string): Promise<void> {
    this.outbox.push({ to, body });
    if (this.outbox.length > MAX_KEPT) {
      this.outbox.shift();
    }
    return Promise.resolve();
  }

  get sent(): readonly SentSms[] {
    return [...this.outbox];
  }

  lastTo(to: string): SentSms | undefined {
    return this.outbox.findLast((message) => message.to === to);
  }

  clear(): void {
    this.outbox = [];
  }
}
