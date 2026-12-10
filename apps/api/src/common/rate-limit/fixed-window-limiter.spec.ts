import { FixedWindowLimiter } from './fixed-window-limiter.js';

describe('FixedWindowLimiter', () => {
  let now = 1_000_000;
  const limiter = () => new FixedWindowLimiter(3, 60_000, () => now);

  beforeEach(() => {
    now = 1_000_000;
  });

  it('allows the limit and then refuses, saying how long to wait', () => {
    const subject = limiter();
    expect([1, 2, 3].map(() => subject.hit('a'))).toEqual([
      { allowed: true },
      { allowed: true },
      { allowed: true },
    ]);

    now += 20_000;
    expect(subject.hit('a')).toEqual({ allowed: false, retryAfterSeconds: 40 });
  });

  it('keeps refusing until the window ends, then starts a fresh count', () => {
    const subject = limiter();
    for (let count = 0; count < 3; count += 1) subject.hit('a');

    now += 59_999;
    expect(subject.hit('a')).toMatchObject({ allowed: false, retryAfterSeconds: 1 });
    now += 1;
    expect(subject.hit('a')).toEqual({ allowed: true });
  });

  it('counts each key separately', () => {
    const subject = limiter();
    for (let count = 0; count < 3; count += 1) subject.hit('a');

    expect(subject.hit('a')).toMatchObject({ allowed: false });
    expect(subject.hit('b')).toEqual({ allowed: true });
  });

  it('does not count refused requests, so the window still ends on time', () => {
    const subject = limiter();
    for (let count = 0; count < 50; count += 1) subject.hit('a');

    now += 60_000;
    expect(subject.hit('a')).toEqual({ allowed: true });
  });
});
