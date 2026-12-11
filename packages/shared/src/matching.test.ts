import { describe, expect, it } from 'vitest';
import {
  DAILY_BATCH_MAX,
  distanceKm,
  filterCandidates,
  pickDailyCandidates,
  reasonForCandidate,
  scoreCandidate,
  type MatchProfile,
} from './matching.js';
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
    meeting: { category: 'woman', wantToMeet: ['man', 'woman', 'non-binary'] },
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

describe('filterCandidates: who members want to meet', () => {
  const meeting = (
    category: 'man' | 'woman' | 'non-binary',
    wantToMeet: Array<typeof category>,
  ) => ({
    category,
    wantToMeet,
  });

  it('shows only the groups the viewer wants to meet', () => {
    const viewer = member('me', { meeting: meeting('woman', ['man']) });
    const man = member('man', { meeting: meeting('man', ['woman']) });
    const woman = member('woman', { meeting: meeting('woman', ['woman']) });
    const nonBinary = member('nb', { meeting: meeting('non-binary', ['woman']) });
    expect(ids(filterCandidates(viewer, [man, woman, nonBinary], none))).toEqual(['man']);
  });

  it('works both ways: a candidate who does not want the viewer is not shown', () => {
    const viewer = member('me', { meeting: meeting('woman', ['man']) });
    const wantsMen = member('a', { meeting: meeting('man', ['man']) });
    expect(ids(filterCandidates(viewer, [wantsMen], none))).toEqual([]);
    expect(ids(filterCandidates(wantsMen, [viewer], none))).toEqual([]);
  });

  it('matches two women who both want women, and a group of several', () => {
    const viewer = member('me', { meeting: meeting('woman', ['woman', 'non-binary']) });
    const a = member('a', { meeting: meeting('woman', ['woman']) });
    const b = member('b', { meeting: meeting('non-binary', ['woman', 'man']) });
    expect(ids(filterCandidates(viewer, [a, b], none))).toEqual(['a', 'b']);
  });

  it('leaves out anyone who has not set it, and shows nothing to a viewer who has not', () => {
    const viewer = member('me');
    expect(ids(filterCandidates(viewer, [member('a', { meeting: null })], none))).toEqual([]);
    expect(ids(filterCandidates(member('me', { meeting: null }), [member('a')], none))).toEqual([]);
  });

  it('keeps picked batches and reasons free of it', () => {
    const viewer = member('me', { meeting: meeting('woman', ['man']) });
    const man = member('man', { meeting: meeting('man', ['woman']) });
    expect(
      ids(
        pickDailyCandidates(
          viewer,
          [man, member('w', { meeting: meeting('woman', ['man']) })],
          none,
        ),
      ),
    ).toEqual(['man']);
    expect(reasonForCandidate(viewer, man)).not.toMatch(/\b(man|men|woman|women|non-binary)\b/i);
  });
});

describe('pickDailyCandidates', () => {
  const viewer = member('me', {
    interests: ['walking', 'coffee', 'chess'],
    availability: [
      { day: 'sat', part: 'morning' },
      { day: 'sun', part: 'morning' },
    ],
  });

  it('puts better fits first', () => {
    const weak = member('weak', { interests: [], availability: [], goal: 'not-sure' });
    const mid = member('mid', { interests: ['walking'] });
    const strong = member('strong', { interests: ['walking', 'coffee'] });
    expect(ids(pickDailyCandidates(viewer, [weak, mid, strong], none))).toEqual([
      'strong',
      'mid',
      'weak',
    ]);
  });

  it('prefers nearer members when all else is equal', () => {
    const wide = member('me', { preferences: { ...DEFAULT_PREFERENCES, distanceKm: 40 } });
    const list = [member('far', ILKLEY), member('near')];
    expect(ids(pickDailyCandidates(wide, list, none))).toEqual(['near', 'far']);
  });

  it('returns at most 10 and all of them when fewer than 10 fit', () => {
    const many = Array.from({ length: 14 }, (_, i) => member(`m${String(i).padStart(2, '0')}`));
    expect(pickDailyCandidates(viewer, many, none)).toHaveLength(DAILY_BATCH_MAX);
    expect(pickDailyCandidates(viewer, many.slice(0, 4), none)).toHaveLength(4);
  });

  it('gives the same order every time, breaking ties on id', () => {
    const list = [member('c'), member('a'), member('b')];
    expect(ids(pickDailyCandidates(viewer, list, none))).toEqual(['a', 'b', 'c']);
    expect(ids(pickDailyCandidates(viewer, [...list].reverse(), none))).toEqual(['a', 'b', 'c']);
  });

  it('never picks anyone the filter removes', () => {
    const list = [member('ok'), member('blocked'), member('pending', { status: 'pending' })];
    expect(ids(pickDailyCandidates(viewer, list, new Set(['blocked'])))).toEqual(['ok']);
  });

  it('ignores payment status', () => {
    const plain = member('a', { interests: [] });
    const paying = { ...member('b', { interests: [] }), subscription: 'plus', boosted: true };
    const scoreOf = (m: MatchProfile): number => scoreCandidate(viewer, m);
    expect(scoreOf(paying)).toBe(scoreOf(member('b', { interests: [] })));
    expect(ids(pickDailyCandidates(viewer, [paying, plain], none))).toEqual(['a', 'b']);
  });
});

describe('reasonForCandidate', () => {
  const viewer = member('viewer', {
    interests: ['Walking', 'cooking', 'chess'],
    availability: [
      { day: 'sat', part: 'morning' },
      { day: 'sun', part: 'evening' },
    ],
  });

  it('names shared interests first, ignoring case, at most two', () => {
    const other = member('a', {
      interests: ['walking', 'COOKING', 'chess'],
      goal: 'short-term',
      availability: viewer.availability,
    });
    expect(reasonForCandidate(viewer, other)).toBe(
      'You both like Walking and cooking. You are both free on Saturday mornings and Sunday evenings.',
    );
  });

  it('falls back to goal, then distance, when nothing else is shared', () => {
    const other = member('b', { interests: ['diving'], availability: [], ...ILKLEY });
    expect(reasonForCandidate(viewer, other)).toBe(
      'You both want a long-term relationship. They live about 14 miles away.',
    );
  });

  it('always gives a reason, even when only distance applies', () => {
    const other = member('c', { interests: [], availability: [], goal: 'not-sure' });
    expect(reasonForCandidate(viewer, other)).toBe('They live less than a mile away.');
  });

  it('says "1 mile" in the singular', () => {
    const other = member('d', { interests: [], availability: [], goal: 'not-sure', lat: 53.814 });
    expect(reasonForCandidate(viewer, other)).toBe('They live about 1 mile away.');
  });

  it('has a plain sentence for every goal', () => {
    const goals = ['long-term', 'short-term', 'friendship-first', 'not-sure'] as const;
    for (const goal of goals) {
      const reason = reasonForCandidate(
        member('v', { goal, interests: [], availability: [] }),
        member('w', { goal, interests: [], availability: [] }),
      );
      expect(reason).toMatch(/^You (both|are both) .*\. They live less than a mile away\.$/);
    }
  });

  it('never mentions payment, gender or orientation', () => {
    const other = member('e', { interests: ['walking'] });
    expect(reasonForCandidate(viewer, other)).not.toMatch(/premium|plus|paid|gender|orientation/i);
  });
});
