import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const repoFile = (name: string): string =>
  readFileSync(new URL(`../../../../${name}`, import.meta.url), 'utf8');

describe('session token setup', () => {
  it('has one signing key in .env.example', () => {
    const keys = repoFile('.env.example')
      .split('\n')
      .map((line) => (line.split('=')[0] ?? '').trim())
      .filter((name) => /JWT|SESSION/.test(name) && !name.startsWith('#'));
    expect(keys).toEqual(['SESSION_JWT_KEY']);
  });

  it('has one session token module', () => {
    expect(existsSync(new URL('./session-token.service.ts', import.meta.url))).toBe(false);
  });

  it('lists each backlog step id once', () => {
    const ids = [...repoFile('BACKLOG.md').matchAll(/^\s*- \[[ x]\] (T\d+(?:\.\w+)?)\b/gm)].map(
      (m) => m[1],
    );
    const repeated = ids.filter((id, i) => ids.indexOf(id) !== i);
    expect(repeated).toEqual([]);
  });
});
