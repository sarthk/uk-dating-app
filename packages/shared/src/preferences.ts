import { z } from 'zod';
import { RELATIONSHIP_GOALS, type RelationshipGoal } from './profile.js';

export const MIN_AGE_PREFERENCE = 18;
export const MAX_AGE_PREFERENCE = 99;
export const MAX_DISTANCE_KM = 100;
export const MAX_DEALBREAKERS = 2;

// Members see and type miles; the API and table keep whole kilometres.
const KM_PER_MILE = 1.609344;
export const MAX_DISTANCE_MILES = Math.floor(MAX_DISTANCE_KM / KM_PER_MILE);
export const milesToKm = (miles: number): number => Math.round(miles * KM_PER_MILE);
export const kmToMiles = (km: number): number => Math.max(1, Math.round(km / KM_PER_MILE));

// The only dealbreakers on offer (spec section 4, step 4: "two dealbreakers"). Each one can be
// checked from what profiles already hold, and none is about a protected characteristic.
export const DEALBREAKERS = ['no-shared-interests', 'no-shared-availability'] as const;
export type Dealbreaker = (typeof DEALBREAKERS)[number];

export interface Preferences {
  ageMin: number;
  ageMax: number;
  distanceKm: number;
  // The goals the member is open to in a match. Empty means any goal.
  goals: RelationshipGoal[];
  dealbreakers: Dealbreaker[];
}

// What a member who has not set preferences gets. Matches the column defaults in `preferences`.
export const DEFAULT_PREFERENCES: Preferences = {
  ageMin: MIN_AGE_PREFERENCE,
  ageMax: MAX_AGE_PREFERENCE,
  distanceKm: 25,
  goals: [],
  dealbreakers: [],
};

const ageSchema = z
  .number({ error: 'Enter an age.' })
  .int('Enter a whole number for age.')
  .min(MIN_AGE_PREFERENCE, `The youngest age is ${MIN_AGE_PREFERENCE}.`)
  .max(MAX_AGE_PREFERENCE, `The oldest age is ${MAX_AGE_PREFERENCE}.`);

// Body of PUT /me/preferences: the whole set every time, so there is never a half-saved state.
export const preferencesBodySchema = z
  .strictObject({
    ageMin: ageSchema,
    ageMax: ageSchema,
    distanceKm: z
      .number({ error: 'Enter a distance in kilometres.' })
      .int('Enter a whole number of kilometres.')
      .min(1, 'Choose at least 1 km.')
      .max(MAX_DISTANCE_KM, `Choose ${MAX_DISTANCE_KM} km or less.`),
    goals: z
      .array(z.enum(RELATIONSHIP_GOALS, { error: 'Choose from the goals we offer.' }))
      .max(RELATIONSHIP_GOALS.length)
      .refine((goals) => new Set(goals).size === goals.length, 'Choose each goal once.'),
    dealbreakers: z
      .array(z.enum(DEALBREAKERS, { error: 'Choose from the dealbreakers we offer.' }))
      .max(MAX_DEALBREAKERS, `Choose up to ${MAX_DEALBREAKERS} dealbreakers.`)
      .refine((items) => new Set(items).size === items.length, 'Choose each dealbreaker once.'),
  })
  .refine((body) => body.ageMax >= body.ageMin, {
    message: 'The oldest age cannot be lower than the youngest.',
    path: ['ageMax'],
  });

export type PreferencesBody = z.output<typeof preferencesBodySchema>;
