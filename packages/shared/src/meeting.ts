import { z } from 'zod';

// Who a member is and who they want to meet (issue #50). This says something about sexual
// orientation, so it is special category data (UK GDPR Article 9): only the matching filter may
// read it, and it never appears in a reason, a log or another member's screen.
export const MEETING_CATEGORIES = ['man', 'woman', 'non-binary'] as const;
export type MeetingCategory = (typeof MEETING_CATEGORIES)[number];

export interface MeetingPreference {
  // The group the member is shown to others as, for matching only.
  category: MeetingCategory;
  // The groups the member wants to see. Never empty.
  wantToMeet: MeetingCategory[];
}

const categorySchema = z.enum(MEETING_CATEGORIES, { error: 'Choose from the options we offer.' });

// Body of PUT /me/meeting-preference: both answers every time.
export const meetingPreferenceBodySchema = z.strictObject({
  category: categorySchema,
  wantToMeet: z
    .array(categorySchema)
    .min(1, 'Choose at least one group.')
    .max(MEETING_CATEGORIES.length)
    .refine((items) => new Set(items).size === items.length, 'Choose each group once.'),
});

export type MeetingPreferenceBody = z.output<typeof meetingPreferenceBodySchema>;
