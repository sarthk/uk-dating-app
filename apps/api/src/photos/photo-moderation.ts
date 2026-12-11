// Photo moderation sits behind this interface (CLAUDE.md: no real vendors in dev or tests). A real
// adapter can be added later; it must never log the photo, its URL or the score against a member.
export const PHOTO_MODERATOR = Symbol('PHOTO_MODERATOR');

export interface PhotoReview {
  // 0 to 1: how likely the picture is AI-generated (docs/spec.md section 2, principle 7).
  aiGeneratedScore: number;
  // Nudity, violence or anything else the vendor flags as not allowed.
  unsafe: boolean;
}

export interface PhotoModerator {
  review(bytes: Buffer): Promise<PhotoReview>;
}

// At or above this score a photo is treated as AI-generated and rejected. Set on the cautious side:
// a real photo wrongly rejected can be replaced, a fake face shown to members cannot be unseen.
export const AI_GENERATED_REJECT_SCORE = 0.7;

export interface ModerationOutcome {
  moderationStatus: 'approved' | 'rejected';
  aiGeneratedScore: number;
}

export function decidePhoto(review: PhotoReview): ModerationOutcome {
  const rejected = review.unsafe || review.aiGeneratedScore >= AI_GENERATED_REJECT_SCORE;
  return {
    moderationStatus: rejected ? 'rejected' : 'approved',
    aiGeneratedScore: review.aiGeneratedScore,
  };
}

// Reads a marker in the file so tests can ask for each outcome: "AI-GENERATED" scores 0.95,
// "UNSAFE" is flagged, anything else is a clean photo with a low score.
export class MockPhotoModerator implements PhotoModerator {
  review(bytes: Buffer): Promise<PhotoReview> {
    const text = bytes.toString('latin1');
    return Promise.resolve({
      aiGeneratedScore: text.includes('AI-GENERATED') ? 0.95 : 0.02,
      unsafe: text.includes('UNSAFE'),
    });
  }
}

// Only the mock exists until the owner picks and contracts a moderation vendor, so production
// refuses to start rather than approving photos nobody checked.
export function createPhotoModerator(nodeEnv: string | undefined): PhotoModerator {
  if (nodeEnv === 'production') {
    throw new Error('No photo moderation is configured for production.');
  }
  return new MockPhotoModerator();
}
