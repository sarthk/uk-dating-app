import { randomBytes, randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { EnvFieldKeyProvider, FieldDecryptionError } from '../src/crypto/field-encryption.js';
import { runMigrations } from '../src/database/migrate.js';
import {
  getMeetingPreference,
  getPrivateProfile,
  getVerificationResult,
  recordVerification,
  saveMeetingPreference,
  savePrivateProfile,
} from '../src/database/special-category.js';
import {
  adminUrl,
  createTestDatabase,
  insertUser,
  type TestDatabase,
} from './helpers/test-database.js';

describe.skipIf(!adminUrl)('special category data', () => {
  const provider = new EnvFieldKeyProvider(randomBytes(32).toString('base64'), 'test');
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  });

  afterAll(async () => {
    await testDb.drop();
  });

  const rawBytes = async (sql: string, values: unknown[]): Promise<Buffer> => {
    const { rows } = await testDb.client.query<{ value: Buffer }>(sql, values);
    return rows[0]?.value as Buffer;
  };

  it('stores gender and orientation encrypted and reads them back', async () => {
    const userId = await insertUser(testDb.client, 'special-a');
    await savePrivateProfile(testDb.client, provider, userId, {
      gender: 'trans woman',
      orientation: 'bisexual',
    });

    await expect(getPrivateProfile(testDb.client, provider, userId)).resolves.toEqual({
      gender: 'trans woman',
      orientation: 'bisexual',
    });

    const gender = await rawBytes(
      'SELECT gender_encrypted AS value FROM profile_private WHERE user_id = $1',
      [userId],
    );
    const orientation = await rawBytes(
      'SELECT orientation_encrypted AS value FROM profile_private WHERE user_id = $1',
      [userId],
    );
    expect(gender.toString('latin1')).not.toContain('woman');
    expect(orientation.toString('latin1')).not.toContain('bisexual');
  });

  it('returns nothing for a user with no private profile and can clear values', async () => {
    const userId = await insertUser(testDb.client, 'special-b');
    await expect(getPrivateProfile(testDb.client, provider, userId)).resolves.toEqual({
      gender: null,
      orientation: null,
    });

    await savePrivateProfile(testDb.client, provider, userId, {
      gender: 'man',
      orientation: 'gay',
    });
    await savePrivateProfile(testDb.client, provider, userId, { gender: 'man', orientation: null });
    await expect(getPrivateProfile(testDb.client, provider, userId)).resolves.toEqual({
      gender: 'man',
      orientation: null,
    });
  });

  it('stores who the member wants to meet encrypted, reads it back and can clear it', async () => {
    const userId = await insertUser(testDb.client, 'special-meeting');
    await expect(getMeetingPreference(testDb.client, provider, userId)).resolves.toBeNull();

    await saveMeetingPreference(testDb.client, provider, userId, {
      category: 'non-binary',
      wantToMeet: ['woman', 'man'],
    });
    await expect(getMeetingPreference(testDb.client, provider, userId)).resolves.toEqual({
      category: 'non-binary',
      wantToMeet: ['man', 'woman'],
    });
    const raw = await rawBytes(
      'SELECT want_to_meet_encrypted AS value FROM profile_private WHERE user_id = $1',
      [userId],
    );
    expect(raw.toString('latin1')).not.toContain('woman');

    await saveMeetingPreference(testDb.client, provider, userId, null);
    await expect(getMeetingPreference(testDb.client, provider, userId)).resolves.toBeNull();
  });

  it('stores the verification result encrypted and reads it back', async () => {
    const userId = await insertUser(testDb.client, 'special-c');
    const id = await recordVerification(testDb.client, provider, {
      userId,
      method: 'mock',
      vendorRef: 'mock-ref-1',
      result: 'needs_review',
      checkedAt: new Date('2026-12-10T09:00:00Z'),
    });

    await expect(getVerificationResult(testDb.client, provider, id)).resolves.toBe('needs_review');
    const stored = await rawBytes(
      'SELECT result_encrypted AS value FROM verifications WHERE id = $1',
      [id],
    );
    expect(stored.toString('latin1')).not.toContain('needs_review');
    await expect(getVerificationResult(testDb.client, provider, randomUUID())).resolves.toBeNull();
  });

  it('refuses ciphertext copied from one user to another', async () => {
    const alice = await insertUser(testDb.client, 'special-d');
    const bob = await insertUser(testDb.client, 'special-e');
    await savePrivateProfile(testDb.client, provider, alice, {
      gender: 'woman',
      orientation: 'straight',
    });
    await savePrivateProfile(testDb.client, provider, bob, {
      gender: 'man',
      orientation: 'straight',
    });

    await testDb.client.query(
      `UPDATE profile_private
       SET gender_encrypted = (SELECT gender_encrypted FROM profile_private WHERE user_id = $1)
       WHERE user_id = $2`,
      [alice, bob],
    );

    await expect(getPrivateProfile(testDb.client, provider, bob)).rejects.toThrow(
      FieldDecryptionError,
    );
  });

  it('cannot be read with a different key', async () => {
    const userId = await insertUser(testDb.client, 'special-f');
    await savePrivateProfile(testDb.client, provider, userId, {
      gender: 'woman',
      orientation: null,
    });
    const otherKey = new EnvFieldKeyProvider(randomBytes(32).toString('base64'), 'test');
    await expect(getPrivateProfile(testDb.client, otherKey, userId)).rejects.toThrow(
      FieldDecryptionError,
    );
  });

  it('moves ciphertext between tables when the migration is rolled back and reapplied', async () => {
    const userId = await insertUser(testDb.client, 'special-g');
    await savePrivateProfile(testDb.client, provider, userId, {
      gender: 'woman',
      orientation: 'lesbian',
    });
    await testDb.client.query(
      "INSERT INTO profiles (user_id, display_name, goal) VALUES ($1, 'Test', 'long-term')",
      [userId],
    );

    // Undo this migration and every later one, so the test keeps working as migrations are added.
    const migrations = readdirSync(new URL('../migrations', import.meta.url)).sort();
    const firstToUndo = migrations.indexOf('1796886000000_profile-private.sql');
    await runMigrations(testDb.url, 'down', migrations.length - firstToUndo);
    const { rows: rolledBack } = await testDb.client.query(
      'SELECT gender_encrypted IS NOT NULL AS has_gender FROM profiles WHERE user_id = $1',
      [userId],
    );
    expect(rolledBack[0]?.has_gender).toBe(true);

    await runMigrations(testDb.url, 'up');
    await expect(getPrivateProfile(testDb.client, provider, userId)).resolves.toEqual({
      gender: 'woman',
      orientation: 'lesbian',
    });
  });
});
