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

// Gender and orientation are written by the member in their own words (spec section 5).
export const SELF_DESCRIPTION_MAX_LENGTH = 40;

export const MAX_PROMPTS = 3;
export const PROMPT_ANSWER_MAX_LENGTH = 200;
export const MAX_INTERESTS = 8;
export const INTEREST_MAX_LENGTH = 30;

// Guided prompts: members pick a question from this list and write the answer, so the questions
// are always ones we have written (UK English, nothing that invites personal details).
export const PROMPT_QUESTIONS = [
  'A perfect Sunday in Leeds is',
  'The best coffee in the city is',
  'I will always say yes to',
  'The best way to spend an hour is',
  'My ideal first date is',
  'I am happiest when',
  'You will find me at the weekend',
  'A small thing that makes my day is',
] as const;

export const DAYS_OF_WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export const DAY_PARTS = ['morning', 'afternoon', 'evening'] as const;

export type DayOfWeek = (typeof DAYS_OF_WEEK)[number];
export type DayPart = (typeof DAY_PARTS)[number];

// Fields a member can choose to show or hide (spec section 5). Gender and orientation are special
// category data, so the default is the strictest setting and nothing is shown until chosen.
export const VISIBILITY_FIELDS = ['gender', 'orientation'] as const;
export const VISIBILITY_LEVELS = ['only_me', 'matches', 'everyone'] as const;

export type VisibilityField = (typeof VISIBILITY_FIELDS)[number];
export type VisibilityLevel = (typeof VISIBILITY_LEVELS)[number];
export type FieldVisibility = Record<VisibilityField, VisibilityLevel>;

export const DEFAULT_FIELD_VISIBILITY: FieldVisibility = {
  gender: 'only_me',
  orientation: 'only_me',
};

// Whether a viewer may see a field. `matches` shows it once the two members have matched;
// `everyone` shows it to any verified member who can see the profile.
export function canViewerSee(level: VisibilityLevel, viewer: 'owner' | 'match' | 'other'): boolean {
  if (viewer === 'owner') {
    return true;
  }
  if (level === 'everyone') {
    return true;
  }
  return level === 'matches' && viewer === 'match';
}

export interface ProfilePrompt {
  question: (typeof PROMPT_QUESTIONS)[number];
  answer: string;
}

// A weekly time a member is usually free for a date. T18 matches these between two members.
export interface AvailabilitySlot {
  day: DayOfWeek;
  part: DayPart;
}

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

// Needs the member's consent for that field. An empty string or null clears it.
const selfDescriptionSchema = z
  .string()
  .trim()
  .max(
    SELF_DESCRIPTION_MAX_LENGTH,
    `Keep this to ${SELF_DESCRIPTION_MAX_LENGTH} characters or fewer.`,
  )
  .transform((value) => (value === '' ? null : value))
  .nullable();

const goalSchema = z.enum(RELATIONSHIP_GOALS, {
  error: 'Choose what you are looking for.',
});

const promptSchema = z.strictObject({
  question: z.enum(PROMPT_QUESTIONS, { error: 'Choose one of the prompts we offer.' }),
  answer: z
    .string()
    .trim()
    .min(1, 'Write an answer for each prompt you choose.')
    .max(
      PROMPT_ANSWER_MAX_LENGTH,
      `Keep each answer to ${PROMPT_ANSWER_MAX_LENGTH} characters or fewer.`,
    ),
});

const promptsSchema = z
  .array(promptSchema)
  .max(MAX_PROMPTS, `Choose up to ${MAX_PROMPTS} prompts.`)
  .refine((prompts) => new Set(prompts.map((prompt) => prompt.question)).size === prompts.length, {
    message: 'Answer each prompt only once.',
  });

const interestsSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1, 'Interests cannot be blank.')
      .max(
        INTEREST_MAX_LENGTH,
        `Keep each interest to ${INTEREST_MAX_LENGTH} characters or fewer.`,
      ),
  )
  .max(MAX_INTERESTS, `Choose up to ${MAX_INTERESTS} interests.`)
  .refine((interests) => new Set(interests.map((i) => i.toLowerCase())).size === interests.length, {
    message: 'List each interest only once.',
  });

const availabilitySchema = z
  .array(
    z.strictObject({
      day: z.enum(DAYS_OF_WEEK, { error: 'Choose a day of the week.' }),
      part: z.enum(DAY_PARTS, { error: 'Choose morning, afternoon or evening.' }),
    }),
  )
  .max(DAYS_OF_WEEK.length * DAY_PARTS.length, 'Too many times listed.')
  .refine(
    (slots) => new Set(slots.map((slot) => `${slot.day}:${slot.part}`)).size === slots.length,
    {
      message: 'List each time only once.',
    },
  );

const visibilityLevelSchema = z.enum(VISIBILITY_LEVELS, {
  error: 'Choose who can see this: only you, your matches or everyone.',
});

// Any of the fields; the ones left out keep their current setting.
const visibilitySchema = z
  .strictObject({
    gender: visibilityLevelSchema.optional(),
    orientation: visibilityLevelSchema.optional(),
  })
  .refine((visibility) => Object.keys(visibility).length > 0, {
    message: 'Choose a setting to change.',
  });

// Body of PATCH /me: any of these, at least one. The goal can be changed but never removed.
export const updateProfileBodySchema = z
  .strictObject({
    displayName: displayNameSchema.optional(),
    bio: bioSchema.optional(),
    goal: goalSchema.optional(),
    // Each of these replaces the whole list; send [] to clear it.
    prompts: promptsSchema.optional(),
    interests: interestsSchema.optional(),
    availability: availabilitySchema.optional(),
    visibility: visibilitySchema.optional(),
    gender: selfDescriptionSchema.optional(),
    orientation: selfDescriptionSchema.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Send at least one thing to change.',
  });

export type UpdateProfileBody = z.output<typeof updateProfileBodySchema>;

export interface MyProfile {
  displayName: string;
  bio: string | null;
  goal: RelationshipGoal;
  prompts: ProfilePrompt[];
  interests: string[];
  availability: AvailabilitySlot[];
  visibility: FieldVisibility;
  // Special category data: only ever sent to the member themselves, and null without consent.
  gender: string | null;
  orientation: string | null;
}

// Response of GET /me and PATCH /me. `profile` is null until the member has created one.
export interface MeResponse {
  id: string;
  status: 'pending' | 'verified' | 'suspended';
  profile: MyProfile | null;
}
