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
import { MAX_PHOTO_BYTES } from '../src/photos/photo-image.js';
import { adminUrl, createTestDatabase, type TestDatabase } from './helpers/test-database.js';

const jpeg = (extra = 0) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(16 + extra)]);

describe.skipIf(!adminUrl)('POST /photos against a real database', () => {
  const tokens = new SessionTokens(randomBytes(32).toString('base64'), 'test');
  const hasher = new AuthHasher(randomBytes(32).toString('base64'), 'test');
  const storage = new MockPhotoStorage();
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

  it('stores a photo as pending in the first free slot', async () => {
    const userId = await insertUser();
    const first = await upload(userId, jpeg());
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ position: 1, moderationStatus: 'pending' });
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
});
