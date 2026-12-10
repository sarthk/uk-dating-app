import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { runMigrations } from '../src/database/migrate.js';
import { AuthHasher, LOCAL_DEV_AUTH_HASH_KEY } from '../src/auth/auth-hasher.js';
import { EnvFieldKeyProvider, LOCAL_DEV_KEY } from '../src/crypto/field-encryption.js';
import { seedDatabase } from '../src/database/seed.js';
import { getVerificationResult } from '../src/database/special-category.js';

// Needs a Postgres server with PostGIS. Set DATABASE_URL to run it (CI does; see .env.example).
const adminUrl = process.env.DATABASE_URL;

function urlForDatabase(name: string): string {
  const url = new URL(adminUrl as string);
  url.pathname = `/${name}`;
  return url.toString();
}

describe.skipIf(!adminUrl)('database schema', () => {
  const databaseName = `ukdating_test_${randomBytes(4).toString('hex')}`;
  let admin: pg.Client;
  let db: pg.Client;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${databaseName}`);
    await runMigrations(urlForDatabase(databaseName), 'up');
    db = new pg.Client({ connectionString: urlForDatabase(databaseName) });
    await db.connect();
  });

  afterAll(async () => {
    await db.end();
    await admin.query(`DROP DATABASE ${databaseName} WITH (FORCE)`);
    await admin.end();
  });

  const insertUser = async (phoneHash: string): Promise<string> => {
    const { rows } = await db.query<{ id: string }>(
      "INSERT INTO users (phone_hash, dob) VALUES ($1, '1995-05-05') RETURNING id",
      [phoneHash],
    );
    return (rows[0] as { id: string }).id;
  };

  it('creates the five tables with PostGIS available', async () => {
    const { rows } = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = ANY($1)`,
      [['users', 'profiles', 'photos', 'verifications', 'preferences']],
    );
    expect(rows).toHaveLength(5);

    const { rows: postgis } = await db.query('SELECT PostGIS_Version() AS version');
    expect(postgis[0]?.version).toBeTruthy();
  });

  it('starts new users as pending and rejects unknown statuses and duplicate phones', async () => {
    const id = await insertUser('phone-hash-a');
    const { rows } = await db.query('SELECT status FROM users WHERE id = $1', [id]);
    expect(rows[0]?.status).toBe('pending');

    await expect(
      db.query("UPDATE users SET status = 'banned' WHERE id = $1", [id]),
    ).rejects.toThrow();
    await expect(insertUser('phone-hash-a')).rejects.toThrow();
  });

  it('only accepts locations rounded to about 1 km', async () => {
    const id = await insertUser('phone-hash-b');
    const insertProfile = (lon: number, lat: number) =>
      db.query(
        `INSERT INTO profiles (user_id, display_name, goal, location)
         VALUES ($1, 'Test', 'long-term', ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography)
         ON CONFLICT (user_id) DO UPDATE SET location = EXCLUDED.location`,
        [id, lon, lat],
      );

    await expect(insertProfile(-1.5491, 53.8008)).rejects.toThrow(/profiles_location_rounded/);
    await expect(insertProfile(-1.55, 53.8)).resolves.toBeDefined();
  });

  it('allows at most six photos per user and keeps scores between 0 and 1', async () => {
    const id = await insertUser('phone-hash-c');
    const insertPhoto = (position: number, score = 0.1) =>
      db.query(
        'INSERT INTO photos (user_id, url, position, ai_generated_score) VALUES ($1, $2, $3, $4)',
        [id, `local-mock://test/${position}.jpg`, position, score],
      );

    for (const position of [1, 2, 3, 4, 5, 6]) await insertPhoto(position);
    await expect(insertPhoto(7)).rejects.toThrow();
    await expect(insertPhoto(1)).rejects.toThrow();
    await expect(
      db.query('UPDATE photos SET ai_generated_score = 1.5 WHERE user_id = $1', [id]),
    ).rejects.toThrow();

    const { rows } = await db.query(
      'SELECT moderation_status FROM photos WHERE user_id = $1 LIMIT 1',
      [id],
    );
    expect(rows[0]?.moderation_status).toBe('pending');
  });

  it('keeps preferences to adults, a sensible range and two dealbreakers', async () => {
    const id = await insertUser('phone-hash-d');
    const insertPreferences = (ageMin: number, ageMax: number, dealbreakers: string[]) =>
      db.query(
        'INSERT INTO preferences (user_id, age_min, age_max, dealbreakers) VALUES ($1, $2, $3, $4)',
        [id, ageMin, ageMax, dealbreakers],
      );

    await expect(insertPreferences(17, 30, [])).rejects.toThrow();
    await expect(insertPreferences(30, 25, [])).rejects.toThrow();
    await expect(insertPreferences(25, 35, ['a', 'b', 'c'])).rejects.toThrow();
    await expect(insertPreferences(25, 35, ['a', 'b'])).resolves.toBeDefined();
  });

  it('has no column that could hold plaintext special category data or raw selfie video', async () => {
    const { rows } = await db.query<{ table_name: string; column_name: string; data_type: string }>(
      `SELECT table_name, column_name, data_type FROM information_schema.columns
       WHERE table_schema = 'public'
         AND (column_name ~ '(gender|orientation|result|video|selfie)')`,
    );
    const columns = rows
      .map((row) => `${row.table_name}.${row.column_name}:${row.data_type}`)
      .sort();
    expect(columns).toEqual([
      'profile_private.gender_encrypted:bytea',
      'profile_private.orientation_encrypted:bytea',
      'verifications.result_encrypted:bytea',
    ]);
  });

  it('seeds 50 fake Leeds users that satisfy every constraint, and deleting a user removes their data', async () => {
    const hasher = new AuthHasher(LOCAL_DEV_AUTH_HASH_KEY, 'test');
    const keyProvider = new EnvFieldKeyProvider(LOCAL_DEV_KEY, 'test');
    await expect(seedDatabase(db, 50, { hasher, keyProvider })).resolves.toBe(50);

    const { rows } = await db.query(
      `SELECT
         (SELECT count(*) FROM users)::int AS users,
         (SELECT count(*) FROM profiles)::int AS profiles,
         (SELECT count(*) FROM preferences)::int AS preferences,
         (SELECT count(*) FROM photos WHERE moderation_status = 'rejected')::int AS rejected`,
    );
    expect(rows[0]).toEqual({ users: 50, profiles: 50, preferences: 50, rejected: 0 });

    // Seeded numbers sign in as the existing members, and verified members have an encrypted result.
    const { rows: signIn } = await db.query<{ id: string }>(
      'SELECT id FROM users WHERE phone_hash = $1',
      [hasher.phoneHash('+447700900001')],
    );
    expect(signIn).toHaveLength(1);
    const { rows: missing } = await db.query(
      `SELECT count(*)::int AS n FROM verifications WHERE result_encrypted IS NULL`,
    );
    expect(missing[0]?.n).toBe(0);
    const { rows: verification } = await db.query<{ id: string }>(
      'SELECT id FROM verifications WHERE user_id = $1',
      [signIn[0]?.id],
    );
    await expect(
      getVerificationResult(db, keyProvider, verification[0]?.id as string),
    ).resolves.toBe('passed');

    await db.query("DELETE FROM users WHERE id = '00000000-0000-4000-8000-000000000001'");
    const { rows: left } = await db.query(
      "SELECT (SELECT count(*) FROM photos WHERE user_id = '00000000-0000-4000-8000-000000000001')::int AS photos",
    );
    expect(left[0]?.photos).toBe(0);
  });

  it('refuses to seed in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
      await expect(seedDatabase(db)).rejects.toThrow(/production/);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('rolls back cleanly', async () => {
    await runMigrations(urlForDatabase(databaseName), 'down', Infinity);
    const { rows } = await db.query(
      "SELECT count(*)::int AS tables FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'users'",
    );
    expect(rows[0]?.tables).toBe(0);
  });
});
