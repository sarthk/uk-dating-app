import { createHash } from 'node:crypto';
import { AuthHasher, LOCAL_DEV_AUTH_HASH_KEY } from '../auth/auth-hasher.js';
import { buildSeedUsers } from './seed-data.js';

const hasher = new AuthHasher(LOCAL_DEV_AUTH_HASH_KEY, 'test');

describe('buildSeedUsers', () => {
  const users = buildSeedUsers(hasher);

  it('builds 50 users with unique ids and phone hashes', () => {
    expect(users).toHaveLength(50);
    expect(new Set(users.map((user) => user.id)).size).toBe(50);
    expect(new Set(users.map((user) => user.phoneHash)).size).toBe(50);
  });

  it('hashes seeded phone numbers exactly as sign-in does, so they can sign in', () => {
    users.forEach((user, index) => {
      const number = `+447700900${String(index + 1).padStart(3, '0')}`;
      expect(user.phoneHash).toBe(hasher.phoneHash(number));
    });
    expect(users[0]?.phoneHash).not.toBe(
      createHash('sha256').update('+447700900001').digest('hex'),
    );
  });

  it('is identical on every run', () => {
    expect(buildSeedUsers(hasher)).toEqual(users);
  });

  it('places everyone in Leeds, rounded to about 1 km', () => {
    for (const { location } of users) {
      expect(location.lat).toBeGreaterThan(53.7);
      expect(location.lat).toBeLessThan(53.9);
      expect(location.lon).toBeGreaterThan(-1.7);
      expect(location.lon).toBeLessThan(-1.4);
      expect(Math.round(location.lat * 100) / 100).toBe(location.lat);
      expect(Math.round(location.lon * 100) / 100).toBe(location.lon);
    }
  });

  it('gives every user 3 to 6 photos and only serves photos of verified users as approved', () => {
    for (const user of users) {
      expect(user.photos.length).toBeGreaterThanOrEqual(3);
      expect(user.photos.length).toBeLessThanOrEqual(6);
      for (const photo of user.photos) {
        expect(photo.moderationStatus).toBe(user.status === 'verified' ? 'approved' : 'pending');
      }
    }
  });

  it('makes every user an adult with a valid preference range and at most two dealbreakers', () => {
    for (const user of users) {
      const age = 2026 - Number(user.dob.slice(0, 4));
      expect(age).toBeGreaterThanOrEqual(21);
      expect(user.preferences.ageMax).toBeGreaterThanOrEqual(user.preferences.ageMin);
      expect(user.preferences.dealbreakers.length).toBeLessThanOrEqual(2);
    }
  });

  it('has a verification record only for verified users, and holds no special category data', () => {
    for (const user of users) {
      expect(user.verification !== null).toBe(user.status === 'verified');
      if (user.verification) {
        expect(user.verification.result).toBe('passed');
      }
      expect(user).not.toHaveProperty('gender');
      expect(user).not.toHaveProperty('orientation');
    }
  });
});
