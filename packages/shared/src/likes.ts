import { z } from 'zod';

export const LIKE_COMMENT_MAX_LENGTH = 300;

// Body of POST /likes: who to like, and an optional short comment.
export const likeBodySchema = z.strictObject({
  memberId: z.uuid({ error: 'Choose a member to like.' }),
  comment: z
    .string({ error: 'Write a comment or leave it out.' })
    .trim()
    .min(1, 'Write a comment or leave it out.')
    .max(
      LIKE_COMMENT_MAX_LENGTH,
      `Keep comments to ${LIKE_COMMENT_MAX_LENGTH} characters or fewer.`,
    )
    .optional(),
});

export type LikeBody = z.output<typeof likeBodySchema>;

export interface LikeResponse {
  // How many more likes the member can send today.
  remainingToday: number;
}
