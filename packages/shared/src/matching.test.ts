import { describe, expect, it } from 'vitest';
import { distanceKm, filterCandidates, type MatchProfile } from './matching.js';
import { DEFAULT_PREFERENCES } from './preferences.js';

// Leeds city centre, Ilkley (about 25 km away) and London.
const LEEDS = { lat: 53.8, lng: -1.55 };
const ILKLEY = { lat: 53.93, lng: -1.82 };
const LONDON = { lat: 51.51, lng: -0.13 };

function member(id: string, overrides: Partial<MatchProfile> = {}): MatchProfile {
  return {
    id,
    status: 'verified',
    ageYears: 30,
    ...LEEDS,
    goal: 'long-term',
    interests: ['walking'],
    availability: [{ day: 'sat', part: 'morning' }],
    preferences: { ...DEFAULT_PREFERENCES },
    ...overrides,
  };
}

const ids = (list: MatchProfile[]): string[] => list.map((m) => m.id);
const none = new Set<string>();

describe('distanceKm', () => {
  it('is zero for the same point and about 25 km from Leeds to Ilkley', () => {
    expect(distanceKm(LEEDS, LEEDS)).toBe(0);
    expect(distanceKm(LEEDS, ILKLEY)).toBeGreaterThan(20);
    expect(distanceKm(LEEDS, ILKLEY)).toBeLessThan(30);
  });
});

describe('filterCandidates', () => {
  const viewer = member('me');

  it('keeps verified members who fit', () => {
    expect(ids(filterCandidates(viewer, [member('a'), member('b')], none))).toEqual(['a', 'b']);
  });

  it('never shows pending or suspended members', () => {
    const list = [member('p', { status: 'pending' }), member('s', { status: 'suspended' })];
    expect(filterCandidates(viewer, list, none)).toEqual([]);
  });

  it('shows nobody to a viewer who is not verified', () => {
    expect(filterCandidates(member('me', { status: 'pending' }), [member('a')], none)).toEqual([]);
  });

  it('never includes the viewer', () => {
    expect(filterCandidates(viewer, [viewer], none)).toEqual([]);
  });

  it('removes blocked members, whichever way the block went', () => {
    expect(ids(filterCandidates(viewer, [member('a'), member('b')], new Set(['a'])))).toEqual([
      'b',
    ]);
  });

  it('applies the age range, both ends included', () => {
    const picky = member('me', { preferences: { ...DEFAULT_PREFERENCES, ageMin: 28, ageMax: 32 } });
    const list = [27, 28, 32, 33].map((age) => member(`age${age}`, { ageYears: age }));
    expect(ids(filterCandidates(picky, list, none))).toEqual(['age28', 'age32']);
  });

  it('applies the distance limit and the 1 km minimum', () => {
    const near = member('me', { preferences: { ...DEFAULT_PREFERENCES, distanceKm: 10 } });
    const list = [member('here'), member('ilkley', ILKLEY), member('london', LONDON)];
    expect(ids(filterCandidates(near, list, none))).toEqual(['here']);
    const wide = member('me', { preferences: { ...DEFAULT_PREFERENCES, distanceKm: 30 } });
    expect(ids(filterCandidates(wide, list, none))).toEqual(['here', 'ilkley']);
  });

  it('treats an empty goal list as any goal and otherwise needs a listed goal', () => {
    const list = [member('lt'), member('st', { goal: 'short-term' })];
    expect(ids(filterCandidates(viewer, list, none))).toEqual(['lt', 'st']);
    const wantsLong = member('me', {
      preferences: { ...DEFAULT_PREFERENCES, goals: ['long-term'] },
    });
    expect(ids(filterCandidates(wantsLong, list, none))).toEqual(['lt']);
  });

  it('applies the no-shared-interests dealbreaker, ignoring case', () => {
    const strict = member('me', {
      preferences: { ...DEFAULT_PREFERENCES, dealbreakers: ['no-shared-interests'] },
    });
    const list = [
      member('same', { interests: ['Walking'] }),
      member('other', { interests: ['chess'] }),
    ];
    expect(ids(filterCandidates(strict, list, none))).toEqual(['same']);
  });

  it('applies the no-shared-availability dealbreaker', () => {
    const strict = member('me', {
      preferences: { ...DEFAULT_PREFERENCES, dealbreakers: ['no-shared-availability'] },
    });
    const list = [
      member('same'),
      member('other', { availability: [{ day: 'mon', part: 'evening' }] }),
      member('empty', { availability: [] }),
    ];
    expect(ids(filterCandidates(strict, list, none))).toEqual(['same']);
  });

  it('applies preferences both ways: a candidate who ruled the viewer out is not shown', () => {
    const wantsOlder = member('a', { preferences: { ...DEFAULT_PREFERENCES, ageMin: 40 } });
    const farAway = member('b', {
      preferences: { ...DEFAULT_PREFERENCES, distanceKm: 1 },
      ...ILKLEY,
    });
    const wrongGoal = member('c', {
      preferences: { ...DEFAULT_PREFERENCES, goals: ['short-term'] },
    });
    const noOverlap = member('d', {
      preferences: { ...DEFAULT_PREFERENCES, dealbreakers: ['no-shared-interests'] },
      interests: ['chess'],
    });
    const wide = member('me', { preferences: { ...DEFAULT_PREFERENCES, distanceKm: 30 } });
    expect(filterCandidates(wide, [wantsOlder, farAway, wrongGoal, noOverlap], none)).toEqual([]);
  });
});
