import type { AuthHasher } from '../auth/auth-hasher.js';
import { roundCoordinate } from '@uk-dating-app/shared';

// Fake data only. Phone numbers are in Ofcom's reserved drama range (07700 900xxx).
const REFERENCE_DATE = new Date('2026-12-10T00:00:00.000Z');
const LEEDS_CENTRE = { lat: 53.8008, lon: -1.5491 };

const FIRST_NAMES = [
  'Amelia',
  'Oliver',
  'Isla',
  'Noah',
  'Ava',
  'Arthur',
  'Mia',
  'Leo',
  'Freya',
  'Theo',
  'Grace',
  'Oscar',
  'Ruby',
  'Archie',
  'Ella',
  'Harry',
  'Poppy',
  'Jack',
  'Evie',
  'George',
  'Sophie',
  'Alfie',
  'Chloe',
  'Charlie',
  'Lily',
  'Freddie',
  'Maya',
  'Jacob',
  'Hannah',
  'Max',
  'Zara',
  'Ethan',
  'Imogen',
  'Samuel',
  'Nina',
  'Joshua',
  'Aisha',
  'Daniel',
  'Priya',
  'Callum',
  'Beth',
  'Rohan',
  'Ellie',
  'Tom',
  'Safiya',
  'Ben',
  'Holly',
  'Adam',
  'Niamh',
  'Ryan',
];
const GOALS = ['long-term', 'short-term', 'friendship-first', 'not-sure'] as const;
const DEALBREAKERS = ['smoking', 'heavy-drinking', 'wants-children', 'no-pets'] as const;
const PROMPTS = [
  {
    question: 'A perfect Sunday in Leeds is',
    answer: 'a walk round Roundhay Park, then a long lunch.',
  },
  { question: 'The best coffee in the city is', answer: 'wherever has a dog under the table.' },
  { question: 'I will always say yes to', answer: 'a pub quiz, even if I am rubbish at it.' },
];

export interface SeedPhoto {
  position: number;
  url: string;
  moderationStatus: 'pending' | 'approved';
  aiGeneratedScore: number;
}

export interface SeedUser {
  id: string;
  phoneHash: string;
  dob: string;
  status: 'pending' | 'verified';
  displayName: string;
  bio: string;
  prompts: typeof PROMPTS;
  goal: (typeof GOALS)[number];
  location: { lat: number; lon: number };
  photos: SeedPhoto[];
  preferences: {
    ageMin: number;
    ageMax: number;
    distanceKm: number;
    goals: string[];
    dealbreakers: string[];
  };
  verification: { method: 'mock'; vendorRef: string; result: 'passed'; checkedAt: string } | null;
}

// Small deterministic generator so the seed is identical on every run.
function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length)] as T;
}

// Phone hashes come from the same AuthHasher the sign-in flow uses, so seeded numbers
// (+447700900001 and so on) sign in as these existing members.
export function buildSeedUsers(hasher: AuthHasher, count = 50): SeedUser[] {
  const random = mulberry32(2026);

  return Array.from({ length: count }, (_, index) => {
    const number = index + 1;
    const age = 21 + Math.floor(random() * 25);
    const verified = number % 10 !== 0;
    const ageMin = 21 + Math.floor(random() * 8);
    const photoCount = 3 + Math.floor(random() * 4);

    return {
      id: `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`,
      phoneHash: hasher.phoneHash(`+447700900${String(number).padStart(3, '0')}`),
      dob: `${REFERENCE_DATE.getUTCFullYear() - age}-${String(1 + Math.floor(random() * 12)).padStart(2, '0')}-15`,
      status: verified ? 'verified' : 'pending',
      displayName: FIRST_NAMES[index % FIRST_NAMES.length] as string,
      bio: 'Fake seed profile for local development.',
      prompts: PROMPTS,
      goal: pick(GOALS, random),
      location: {
        lat: roundCoordinate(LEEDS_CENTRE.lat + (random() - 0.5) * 0.14),
        lon: roundCoordinate(LEEDS_CENTRE.lon + (random() - 0.5) * 0.24),
      },
      photos: Array.from({ length: photoCount }, (_, photoIndex) => ({
        position: photoIndex + 1,
        url: `local-mock://seed/user-${number}/photo-${photoIndex + 1}.jpg`,
        moderationStatus: verified ? 'approved' : 'pending',
        aiGeneratedScore: Math.round(random() * 100) / 1000,
      })),
      preferences: {
        ageMin,
        ageMax: ageMin + 8 + Math.floor(random() * 12),
        distanceKm: pick([10, 15, 25, 40], random),
        goals: [pick(GOALS, random)],
        dealbreakers: [pick(DEALBREAKERS, random)],
      },
      verification: verified
        ? {
            method: 'mock',
            vendorRef: `mock-ref-${number}`,
            result: 'passed',
            checkedAt: REFERENCE_DATE.toISOString(),
          }
        : null,
    };
  });
}
