import { describe, expect, it } from 'vitest';
import { checkAge, isAdult } from './age.js';

const at = (iso: string) => new Date(iso);

describe('checkAge', () => {
  it('is under age the day before the 18th birthday', () => {
    expect(checkAge('2008-06-16', at('2026-06-15T12:00:00Z'))).toEqual({ status: 'under_age' });
  });

  it('is an adult on the 18th birthday', () => {
    expect(checkAge('2008-06-15', at('2026-06-15T12:00:00Z'))).toEqual({
      status: 'adult',
      age: 18,
    });
  });

  it('returns the age of an older adult', () => {
    expect(checkAge('1990-01-01', at('2026-12-10T12:00:00Z'))).toEqual({
      status: 'adult',
      age: 36,
    });
  });

  it('uses the UK calendar day, not UTC', () => {
    // 23:30 UTC on 14 June is 00:30 on 15 June in London (BST).
    expect(isAdult('2008-06-15', at('2026-06-14T23:30:00Z'))).toBe(true);
    // 23:30 UTC on 14 December is still 14 December in London (GMT).
    expect(isAdult('2008-12-15', at('2026-12-14T23:30:00Z'))).toBe(false);
  });

  it('counts a 29 February birthday from 1 March in other years', () => {
    expect(isAdult('2008-02-29', at('2026-02-28T12:00:00Z'))).toBe(false);
    expect(isAdult('2008-02-29', at('2026-03-01T12:00:00Z'))).toBe(true);
  });

  it('is under age for a child and for a newborn', () => {
    expect(checkAge('2015-05-05', at('2026-12-10T12:00:00Z'))).toEqual({ status: 'under_age' });
    expect(checkAge('2026-12-10', at('2026-12-10T12:00:00Z'))).toEqual({ status: 'under_age' });
  });

  it.each([
    ['2027-01-01'],
    ['2026-12-11'],
    ['2000-02-30'],
    ['2001-02-29'],
    ['2000-13-01'],
    ['1899-12-31'],
    ['01/01/1990'],
    ['1990-1-1'],
    ['1990-01-01T00:00:00Z'],
    [''],
    ['not a date'],
  ])('rejects %j as invalid', (value) => {
    expect(checkAge(value, at('2026-12-10T12:00:00Z'))).toEqual({ status: 'invalid' });
  });

  it('never treats invalid input as an adult', () => {
    expect(isAdult('2000-02-30', at('2026-12-10T12:00:00Z'))).toBe(false);
  });
});
