import { z } from 'zod';

// The relationship goals a member can choose from. A goal is required on every profile and shown
// on the card (spec section 3, feature 3).
export const RELATIONSHIP_GOALS = [
  'long-term',
  'short-term',
  'friendship-first',
  'not-sure',
] as const;

export type RelationshipGoal = (typeof RELATIONSHIP_GOALS)[number];

export const DISPLAY_NAME_MAX_LENGTH = 50;
export const BIO_MAX_LENGTH = 500;

const displayNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter the name you would like to be shown.')
  .max(
    DISPLAY_NAME_MAX_LENGTH,
    `Keep your name to ${DISPLAY_NAME_MAX_LENGTH} characters or fewer.`,
  );

// An empty bio clears it. The messages never repeat what was typed.
const bioSchema = z
  .string()
  .trim()
  .max(BIO_MAX_LENGTH, `Keep your bio to ${BIO_MAX_LENGTH} characters or fewer.`)
  .transform((value) => (value === '' ? null : value))
  .nullable();

const goalSchema = z.enum(RELATIONSHIP_GOALS, {
  error: 'Choose what you are looking for.',
});

// Body of PATCH /me: any of these, at least one. The goal can be changed but never removed.
export const updateProfileBodySchema = z
  .strictObject({
    displayName: displayNameSchema.optional(),
    bio: bioSchema.optional(),
    goal: goalSchema.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Send at least one thing to change.',
  });

export type UpdateProfileBody = z.output<typeof updateProfileBodySchema>;

export interface MyProfile {
  displayName: string;
  bio: string | null;
  goal: RelationshipGoal;
}

// Response of GET /me and PATCH /me. `profile` is null until the member has created one.
export interface MeResponse {
  id: string;
  status: 'pending' | 'verified' | 'suspended';
  profile: MyProfile | null;
}
