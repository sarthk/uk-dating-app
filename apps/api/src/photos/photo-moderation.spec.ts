import { describe, expect, it } from 'vitest';
import {
  AI_GENERATED_REJECT_SCORE,
  createPhotoModerator,
  decidePhoto,
  MockPhotoModerator,
} from './photo-moderation.js';

describe('decidePhoto', () => {
  it('approves a clean photo with a low AI score and keeps the score', () => {
    expect(decidePhoto({ aiGeneratedScore: 0.1, unsafe: false })).toEqual({
      moderationStatus: 'approved',
      aiGeneratedScore: 0.1,
    });
  });

  it('rejects at the AI-generated threshold but not just under it', () => {
    expect(
      decidePhoto({ aiGeneratedScore: AI_GENERATED_REJECT_SCORE, unsafe: false }).moderationStatus,
    ).toBe('rejected');
    expect(
      decidePhoto({ aiGeneratedScore: AI_GENERATED_REJECT_SCORE - 0.01, unsafe: false })
        .moderationStatus,
    ).toBe('approved');
  });

  it('rejects an unsafe photo whatever its AI score', () => {
    expect(decidePhoto({ aiGeneratedScore: 0, unsafe: true }).moderationStatus).toBe('rejected');
  });
});

describe('MockPhotoModerator', () => {
  const mock = new MockPhotoModerator();

  it('gives each outcome from a marker in the file', async () => {
    const clean = await mock.review(Buffer.from('plain photo'));
    expect(decidePhoto(clean).moderationStatus).toBe('approved');
    expect(decidePhoto(await mock.review(Buffer.from('xx AI-GENERATED xx'))).moderationStatus).toBe(
      'rejected',
    );
    expect(decidePhoto(await mock.review(Buffer.from('xx UNSAFE xx'))).moderationStatus).toBe(
      'rejected',
    );
  });

  it('is refused in production until a real vendor is chosen', () => {
    expect(createPhotoModerator('test')).toBeInstanceOf(MockPhotoModerator);
    expect(() => createPhotoModerator('production')).toThrow('No photo moderation');
  });
});
