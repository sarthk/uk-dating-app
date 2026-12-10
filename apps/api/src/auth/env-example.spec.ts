import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const repoFile = (name: string): string =>
  readFileSync(new URL(`../../../../${name}`, import.meta.url), 'utf8');

describe('.env.example', () => {
  it('describes the sign-in rate limit once, and says it covers sign-up', () => {
    const comments = repoFile('.env.example')
      .split('\n')
      .filter((line) => line.startsWith('#') && line.includes('Sign-in rate limit'));
    expect(comments).toHaveLength(1);
    expect(comments[0]).toContain('/auth/signup');
  });

  it('does not say in DECISIONS.md that the address limit skips sign-up', () => {
    expect(repoFile('DECISIONS.md')).not.toMatch(/across `\/auth\/otp` and `\/auth\/verify`\s*\(/);
  });
});
