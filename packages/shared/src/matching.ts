import type { MeetingPreference } from './meeting.js';
import type { Preferences } from './preferences.js';
import type { AvailabilitySlot, RelationshipGoal } from './profile.js';

// What the matching rules need to know about one member. The API builds this from the database;
// nothing is about payment. `meeting` is special category data (it implies orientation): the filter
// reads it and nothing else does, and it never reaches a reason, a log or another member.
export interface MatchProfile {
  id: string;
  status: 'pending' | 'verified' | 'suspended';
  ageYears: number;
  // Rounded to about 1 km (spec section 6).
  lat: number;
  lng: number;
  goal: RelationshipGoal;
  interests: string[];
  availability: AvailabilitySlot[];
  preferences: Preferences;
  // null until the member has set it (or after they withdraw consent): they are then left out.
  meeting: MeetingPreference | null;
}

const EARTH_RADIUS_KM = 6371;

export function distanceKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const rad = (degrees: number): number => (degrees * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

const lowerCase = (items: string[]): Set<string> =>
  new Set(items.map((item) => item.toLowerCase()));

export function sharedInterests(a: MatchProfile, b: MatchProfile): string[] {
  const theirs = lowerCase(b.interests);
  return a.interests.filter((interest) => theirs.has(interest.toLowerCase()));
}

export function sharedAvailability(a: MatchProfile, b: MatchProfile): AvailabilitySlot[] {
  return a.availability.filter((slot) =>
    b.availability.some((other) => other.day === slot.day && other.part === slot.part),
  );
}

// Does `candidate` meet what `viewer` asked for? Age, distance, goal and dealbreakers.
function meetsPreferences(viewer: MatchProfile, candidate: MatchProfile): boolean {
  const { ageMin, ageMax, distanceKm: maxKm, goals, dealbreakers } = viewer.preferences;
  if (candidate.ageYears < ageMin || candidate.ageYears > ageMax) {
    return false;
  }
  if (distanceKm(viewer, candidate) > maxKm) {
    return false;
  }
  if (goals.length > 0 && !goals.includes(candidate.goal)) {
    return false;
  }
  if (
    dealbreakers.includes('no-shared-interests') &&
    sharedInterests(viewer, candidate).length === 0
  ) {
    return false;
  }
  if (
    dealbreakers.includes('no-shared-availability') &&
    sharedAvailability(viewer, candidate).length === 0
  ) {
    return false;
  }
  return true;
}

// Both sides must have said they want to meet the other's group (issue #50). Anyone who has not
// set it is matched with nobody, rather than guessed to be open to everyone.
function wantsToMeet(viewer: MatchProfile, candidate: MatchProfile): boolean {
  return (
    viewer.meeting !== null &&
    candidate.meeting !== null &&
    viewer.meeting.wantToMeet.includes(candidate.meeting.category)
  );
}

// Spec section 2, principle 1: only verified members are ever shown to anyone. Preferences apply
// both ways (a member is never shown to someone they have ruled out), and blocks in either
// direction remove the pair. `blockedIds` holds every member the viewer blocked or who blocked them.
export function filterCandidates(
  viewer: MatchProfile,
  candidates: MatchProfile[],
  blockedIds: ReadonlySet<string>,
): MatchProfile[] {
  if (viewer.status !== 'verified') {
    return [];
  }
  return candidates.filter(
    (candidate) =>
      candidate.id !== viewer.id &&
      candidate.status === 'verified' &&
      !blockedIds.has(candidate.id) &&
      wantsToMeet(viewer, candidate) &&
      wantsToMeet(candidate, viewer) &&
      meetsPreferences(viewer, candidate) &&
      meetsPreferences(candidate, viewer),
  );
}

export const DAILY_BATCH_MAX = 10;

const INTEREST_POINTS = 2;
const AVAILABILITY_POINTS = 1;
const SAME_GOAL_POINTS = 3;
const NEARNESS_POINTS = 3;
const SHARED_CAP = 3;

// Higher is a better fit. Only profile fit counts: shared interests, free times, goal and
// nearness. Payment status is deliberately not an input (spec section 2, principle 2).
export function scoreCandidate(viewer: MatchProfile, candidate: MatchProfile): number {
  const interests = Math.min(sharedInterests(viewer, candidate).length, SHARED_CAP);
  const slots = Math.min(sharedAvailability(viewer, candidate).length, SHARED_CAP);
  const sameGoal = viewer.goal === candidate.goal ? SAME_GOAL_POINTS : 0;
  const nearness =
    NEARNESS_POINTS *
    Math.max(0, 1 - distanceKm(viewer, candidate) / viewer.preferences.distanceKm);
  return interests * INTEREST_POINTS + slots * AVAILABILITY_POINTS + sameGoal + nearness;
}

// Fewer, better matches (spec section 2, principle 3): the best 10 who pass the filter, or all of
// them when fewer pass (the spec's 6 to 10 is a target, and we never pad with poor fits). Ties
// break on id so the same input always gives the same batch.
export function pickDailyCandidates(
  viewer: MatchProfile,
  candidates: MatchProfile[],
  blockedIds: ReadonlySet<string>,
): MatchProfile[] {
  return filterCandidates(viewer, candidates, blockedIds)
    .map((candidate) => ({ candidate, score: scoreCandidate(viewer, candidate) }))
    .sort((a, b) => b.score - a.score || a.candidate.id.localeCompare(b.candidate.id))
    .slice(0, DAILY_BATCH_MAX)
    .map(({ candidate }) => candidate);
}

const GOAL_REASONS: Record<RelationshipGoal, string> = {
  'long-term': 'You both want a long-term relationship.',
  'short-term': 'You both want something short-term.',
  'friendship-first': 'You both want to start with friendship.',
  'not-sure': 'You are both still deciding what you want.',
};

const DAY_NAMES: Record<AvailabilitySlot['day'], string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

const KM_PER_MILE = 1.609344;
const MAX_SHARED_SHOWN = 2;

const joinWithAnd = (items: string[]): string => items.join(' and ');

function distanceReason(km: number): string {
  const miles = Math.round(km / KM_PER_MILE);
  if (miles < 1) {
    return 'They live less than a mile away.';
  }
  return `They live about ${miles} ${miles === 1 ? 'mile' : 'miles'} away.`;
}

// The plain-English reason shown on a daily card (spec section 3, feature 4). It only names things
// the candidate has put on their public profile and the viewer's own: shared interests, same goal,
// shared free times and distance. Never gender, orientation or anything about payment. Distance
// always applies, so every candidate gets a reason; we show the first two that do.
export function reasonForCandidate(viewer: MatchProfile, candidate: MatchProfile): string {
  const reasons: string[] = [];
  const interests = sharedInterests(viewer, candidate);
  if (interests.length > 0) {
    reasons.push(`You both like ${joinWithAnd(interests.slice(0, MAX_SHARED_SHOWN))}.`);
  }
  if (viewer.goal === candidate.goal) {
    reasons.push(GOAL_REASONS[viewer.goal]);
  }
  const slots = sharedAvailability(viewer, candidate);
  if (slots.length > 0) {
    const times = slots
      .slice(0, MAX_SHARED_SHOWN)
      .map((slot) => `${DAY_NAMES[slot.day]} ${slot.part}s`);
    reasons.push(`You are both free on ${joinWithAnd(times)}.`);
  }
  reasons.push(distanceReason(distanceKm(viewer, candidate)));
  return reasons.slice(0, 2).join(' ');
}
