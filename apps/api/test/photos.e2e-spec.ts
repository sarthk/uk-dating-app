import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { AuthHasher } from '../src/auth/auth-hasher.js';
import { SessionTokens } from '../src/auth/session-tokens.js';
import { DatabaseService } from '../src/database/database.service.js';
import { PHOTO_STORAGE, MockPhotoStorage } from '../src/photos/photo-storage.js';
import {
  MockPhotoModerator,
  PHOTO_MODERATOR,
  type PhotoModerator,
} from '../src/photos/photo-moderation.js';
import { MAX_PHOTO_BYTES } from '../src/photos/photo-image.js';
import { withUser } from '../src/database/with-user.js';
import { adminUrl, createTestDatabase, type TestDatabase } from './helpers/test-database.js';

// A small valid JPEG: JFIF header, then the scan, then the end marker.
const jpeg = (extra = 0, marker = '', exif = '') =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
    Buffer.from('JFIF' + '\0'.repeat(10)),
    ...(exif
      ? [Buffer.from([0xff, 0xe1, 0x00, exif.length + 8]), Buffer.from(`Exif\0\0${exif}`)]
      : []),
    Buffer.from([0xff, 0xda]),
    Buffer.from(marker),
    Buffer.alloc(16 + extra, 1),
    Buffer.from([0xff, 0xd9]),
  ]);

describe.skipIf(!adminUrl)('POST /photos against a real database', () => {
  const tokens = new SessionTokens(randomBytes(32).toString('base64'), 'test');
  const hasher = new AuthHasher(randomBytes(32).toString('base64'), 'test');
  const storage = new MockPhotoStorage();
  let moderationDown = false;
  const moderator: PhotoModerator = {
    review: (bytes) =>
      moderationDown ? Promise.reject(new Error('down')) : new MockPhotoModerator().review(bytes),
  };
  let testDb: TestDatabase;
  let pool: pg.Pool;
  let app: INestApplication;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    pool = new pg.Pool({ connectionString: testDb.url });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthHasher)
      .useValue(hasher)
      .overrideProvider(SessionTokens)
      .useValue(tokens)
      .overrideProvider(DatabaseService)
      .useValue({ pool })
      .overrideProvider(PHOTO_STORAGE)
      .useValue(storage)
      .overrideProvider(PHOTO_MODERATOR)
      .useValue(moderator)
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
    await testDb.drop();
  });

  beforeEach(async () => {
    await testDb.client.query('TRUNCATE users CASCADE');
  });

  async function insertUser(): Promise<string> {
    const { rows } = await testDb.client.query<{ id: string }>(
      "INSERT INTO users (phone_hash, dob, status) VALUES ($1, '1995-05-05', 'pending') RETURNING id",
      [randomBytes(8).toString('hex')],
    );
    return (rows[0] as { id: string }).id;
  }

  const upload = async (userId: string, body: Buffer) =>
    request(app.getHttpServer())
      .post('/photos')
      .set('Authorization', `Bearer ${await tokens.issueMember(userId)}`)
      .set('Content-Type', 'application/octet-stream')
      .send(body);

  it('stores a photo in the first free slot, approved when moderation passes it', async () => {
    const userId = await insertUser();
    const first = await upload(userId, jpeg());
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ position: 1, moderationStatus: 'approved' });
    const second = await upload(userId, jpeg());
    expect(second.body.position).toBe(2);

    // Freeing slot 1 makes it the next one used.
    await testDb.client.query('DELETE FROM photos WHERE id = $1', [first.body.id]);
    expect((await upload(userId, jpeg())).body.position).toBe(1);
  });

  it('keeps every photo at a different position when uploads arrive together', async () => {
    const userId = await insertUser();
    const results = await Promise.all(Array.from({ length: 6 }, () => upload(userId, jpeg())));
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201, 201]);
    expect(results.map((r) => r.body.position).sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('refuses a seventh photo and keeps no file for it', async () => {
    const userId = await insertUser();
    for (let i = 0; i < 6; i += 1) {
      expect((await upload(userId, jpeg())).status).toBe(201);
    }
    const filesBefore = storage.size;
    const seventh = await upload(userId, jpeg());
    expect(seventh.status).toBe(409);
    expect(storage.size).toBe(filesBefore);
  });

  it('stores the photo without its EXIF location, and refuses a damaged file', async () => {
    const userId = await insertUser();
    const res = await upload(userId, jpeg(0, '', 'GPS-LEEDS'));
    expect(res.status).toBe(201);
    const { rows } = await testDb.client.query<{ url: string }>(
      'SELECT url FROM photos WHERE id = $1',
      [res.body.id],
    );
    const stored = storage.read((rows[0] as { url: string }).url.replace('mock-photos://', ''));
    expect(stored?.toString('latin1')).not.toContain('GPS-LEEDS');
    expect(stored?.subarray(0, 4)).toEqual(Buffer.from([0xff, 0xd8, 0xff, 0xe0]));

    const damaged = await upload(userId, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]));
    expect(damaged.status).toBe(400);
  });

  it('refuses empty, non-image and oversized uploads', async () => {
    const userId = await insertUser();
    expect((await upload(userId, Buffer.alloc(0))).status).toBe(400);
    expect((await upload(userId, Buffer.from('<svg/>'))).status).toBe(415);
    expect((await upload(userId, jpeg(MAX_PHOTO_BYTES))).status).toBe(413);
    const { rows } = await testDb.client.query('SELECT 1 FROM photos');
    expect(rows).toHaveLength(0);
  });

  it('needs a member sign-in', async () => {
    const res = await request(app.getHttpServer()).post('/photos').send(jpeg());
    expect(res.status).toBe(401);
  });

  it('only ever adds to the signed-in member, whatever the request says', async () => {
    const me = await insertUser();
    const other = await insertUser();
    await request(app.getHttpServer())
      .post(`/photos?userId=${other}`)
      .set('Authorization', `Bearer ${await tokens.issueMember(me)}`)
      .set('Content-Type', 'application/octet-stream')
      .send(jpeg());
    const { rows } = await testDb.client.query<{ user_id: string }>('SELECT user_id FROM photos');
    expect(rows.map((r) => r.user_id)).toEqual([me]);
  });

  it('rejects AI-generated and unsafe photos, removes their files and shows them to nobody', async () => {
    const userId = await insertUser();
    const viewer = await insertUser();
    const files = storage.size;
    const ai = await upload(userId, jpeg(0, 'AI-GENERATED'));
    const unsafe = await upload(userId, jpeg(0, 'UNSAFE'));
    expect(ai.body.moderationStatus).toBe('rejected');
    expect(unsafe.body.moderationStatus).toBe('rejected');
    expect(storage.size).toBe(files);
    const { rows } = await testDb.client.query('SELECT id FROM photos WHERE id = ANY($1)', [
      [ai.body.id, unsafe.body.id],
    ]);
    expect(rows).toEqual([]);
    // A verified viewer reads only approved photos (policy photos_select_verified_approved).
    await testDb.client.query("UPDATE users SET status = 'verified' WHERE id = ANY($1)", [
      [userId, viewer],
    ]);
    const clean = await upload(userId, jpeg());
    const seen = await withUser(pool, viewer, (c) =>
      c.query<{ id: string }>('SELECT id FROM photos WHERE user_id = $1', [userId]),
    );
    expect(seen.rows.map((r) => r.id)).toEqual([clean.body.id]);
  });

  it('frees the slot of every rejected photo, so a clean one is still accepted', async () => {
    const userId = await insertUser();
    const files = storage.size;
    for (let i = 0; i < 6; i += 1) {
      expect((await upload(userId, jpeg(0, 'UNSAFE'))).body.moderationStatus).toBe('rejected');
    }
    const clean = await upload(userId, jpeg());
    expect(clean.status).toBe(201);
    expect(clean.body).toMatchObject({ position: 1, moderationStatus: 'approved' });
    expect(storage.size).toBe(files + 1);
  });

  it('keeps nothing and asks the member to retry when moderation is unavailable', async () => {
    const userId = await insertUser();
    const files = storage.size;
    moderationDown = true;
    try {
      const res = await upload(userId, jpeg());
      expect(res.status).toBe(503);
    } finally {
      moderationDown = false;
    }
    const { rows } = await testDb.client.query('SELECT id FROM photos WHERE user_id = $1', [
      userId,
    ]);
    expect(rows).toEqual([]);
    expect(storage.size).toBe(files);
    expect((await upload(userId, jpeg())).status).toBe(201);
  });
});
