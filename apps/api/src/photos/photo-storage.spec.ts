import { describe, expect, it } from 'vitest';
import { createPhotoStorage, MockPhotoStorage } from './photo-storage.js';

describe('photo storage', () => {
  it('mock stores and removes files and returns a URL for the key', async () => {
    const storage = new MockPhotoStorage();
    const url = await storage.put('a/b.jpg', Buffer.from([1]), 'image/jpeg');
    expect(url).toBe('mock-photos://a/b.jpg');
    expect(storage.has('a/b.jpg')).toBe(true);
    await storage.remove('a/b.jpg');
    expect(storage.size).toBe(0);
  });

  it('is refused in production until a real vendor is chosen', () => {
    expect(createPhotoStorage('development')).toBeInstanceOf(MockPhotoStorage);
    expect(() => createPhotoStorage('production')).toThrow('No photo storage');
  });
});
