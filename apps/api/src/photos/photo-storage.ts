// Photo files sit behind this interface (CLAUDE.md: no real vendors in dev or tests). A real
// adapter can be added later; it must never log keys, URLs or file contents.
// ponytail: nothing strips EXIF (which can hold an exact location) before storing. Real storage
// must not be wired until the "strip metadata" step (T10.2c) in BACKLOG.md is done.
export const PHOTO_STORAGE = Symbol('PHOTO_STORAGE');

export interface PhotoStorage {
  // Stores the file under `key` and returns the URL it will be served from.
  put(key: string, bytes: Buffer, contentType: string): Promise<string>;
  remove(key: string): Promise<void>;
}

// Keeps files in memory so tests can read them back.
export class MockPhotoStorage implements PhotoStorage {
  private readonly files = new Map<string, { bytes: Buffer; contentType: string }>();

  put(key: string, bytes: Buffer, contentType: string): Promise<string> {
    this.files.set(key, { bytes, contentType });
    return Promise.resolve(`mock-photos://${key}`);
  }

  remove(key: string): Promise<void> {
    this.files.delete(key);
    return Promise.resolve();
  }

  has(key: string): boolean {
    return this.files.has(key);
  }

  read(key: string): Buffer | undefined {
    return this.files.get(key)?.bytes;
  }

  get size(): number {
    return this.files.size;
  }
}

// Only the mock exists until the owner picks and contracts a storage vendor, so production
// refuses to start rather than silently losing photos.
export function createPhotoStorage(nodeEnv: string | undefined): PhotoStorage {
  if (nodeEnv === 'production') {
    throw new Error('No photo storage is configured for production.');
  }
  return new MockPhotoStorage();
}
