import type { Preferences } from './preferences.js';
import type { AvailabilitySlot, RelationshipGoal } from './profile.js';

// What the matching rules need to know about one member. The API builds this from the database;
// nothing here is special category data (no gender or orientation) and nothing is about payment.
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
      meetsPreferences(viewer, candidate) &&
      meetsPreferences(candidate, viewer),
  );
}
