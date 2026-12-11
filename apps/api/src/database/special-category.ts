import { randomUUID } from 'node:crypto';
import type { QueryResult, QueryResultRow } from 'pg';
import { meetingPreferenceBodySchema, type MeetingPreference } from '@uk-dating-app/shared';
import { decryptField, encryptField, type FieldKeyProvider } from '../crypto/field-encryption.js';

// The only place gender, orientation and verification results are written or read. Values are
// encrypted before they reach the database and decrypted after they leave it. Never log them.

export interface Queryable {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<R>>;
}

export interface PrivateProfile {
  gender: string | null;
  orientation: string | null;
}

export interface NewVerification {
  userId: string;
  method: string;
  vendorRef: string | null;
  result: string;
  checkedAt: Date;
}

// Binds ciphertext to its row and column, so it cannot be copied to another user's row.
function fieldContext(table: string, column: string, rowId: string): string {
  return `${table}.${column}:${rowId}`;
}

function encryptOptional(
  provider: FieldKeyProvider,
  value: string | null,
  context: string,
): Buffer | null {
  return value === null ? null : encryptField(provider, value, context);
}

function decryptOptional(
  provider: FieldKeyProvider,
  stored: Buffer | null,
  context: string,
): string | null {
  return stored === null ? null : decryptField(provider, stored, context);
}

export async function savePrivateProfile(
  db: Queryable,
  provider: FieldKeyProvider,
  userId: string,
  values: PrivateProfile,
): Promise<void> {
  await db.query(
    `INSERT INTO profile_private (user_id, gender_encrypted, orientation_encrypted)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE
       SET gender_encrypted = EXCLUDED.gender_encrypted,
           orientation_encrypted = EXCLUDED.orientation_encrypted`,
    [
      userId,
      encryptOptional(provider, values.gender, fieldContext('profile_private', 'gender', userId)),
      encryptOptional(
        provider,
        values.orientation,
        fieldContext('profile_private', 'orientation', userId),
      ),
    ],
  );
}

// Writes one of the two fields, leaving the other untouched, so two edits arriving together cannot
// overwrite each other. `null` clears it.
export const PRIVATE_COLUMNS = {
  gender: 'gender_encrypted',
  orientation: 'orientation_encrypted',
} as const;

// Everything deleted when a member withdraws each consent (UK GDPR Art. 7(3)). Who they want to
// meet implies orientation, so it goes with the orientation consent.
export const WITHDRAWAL_COLUMNS: Record<string, readonly string[] | undefined> = {
  gender: [PRIVATE_COLUMNS.gender],
  orientation: [PRIVATE_COLUMNS.orientation, 'match_category_encrypted', 'want_to_meet_encrypted'],
};

export async function savePrivateField(
  db: Queryable,
  provider: FieldKeyProvider,
  userId: string,
  field: keyof typeof PRIVATE_COLUMNS,
  value: string | null,
): Promise<void> {
  const column = PRIVATE_COLUMNS[field];
  await db.query(
    `INSERT INTO profile_private (user_id, ${column}) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET ${column} = EXCLUDED.${column}`,
    [userId, encryptOptional(provider, value, fieldContext('profile_private', field, userId))],
  );
}

// Who the member is and who they want to meet, for matching only. `null` clears both values.
export async function saveMeetingPreference(
  db: Queryable,
  provider: FieldKeyProvider,
  userId: string,
  value: MeetingPreference | null,
): Promise<void> {
  await db.query(
    `INSERT INTO profile_private (user_id, match_category_encrypted, want_to_meet_encrypted)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE
       SET match_category_encrypted = EXCLUDED.match_category_encrypted,
           want_to_meet_encrypted = EXCLUDED.want_to_meet_encrypted`,
    [
      userId,
      encryptOptional(
        provider,
        value && value.category,
        fieldContext('profile_private', 'match_category', userId),
      ),
      encryptOptional(
        provider,
        value && JSON.stringify([...value.wantToMeet].sort()),
        fieldContext('profile_private', 'want_to_meet', userId),
      ),
    ],
  );
}

// `null` unless both values are stored and valid.
export async function getMeetingPreference(
  db: Queryable,
  provider: FieldKeyProvider,
  userId: string,
): Promise<MeetingPreference | null> {
  const { rows } = await db.query<{
    match_category_encrypted: Buffer | null;
    want_to_meet_encrypted: Buffer | null;
  }>(
    'SELECT match_category_encrypted, want_to_meet_encrypted FROM profile_private WHERE user_id = $1',
    [userId],
  );
  const row = rows[0];
  const category = decryptOptional(
    provider,
    row?.match_category_encrypted ?? null,
    fieldContext('profile_private', 'match_category', userId),
  );
  const wantToMeet = decryptOptional(
    provider,
    row?.want_to_meet_encrypted ?? null,
    fieldContext('profile_private', 'want_to_meet', userId),
  );
  if (category === null || wantToMeet === null) {
    return null;
  }
  const parsed = meetingPreferenceBodySchema.safeParse({
    category,
    wantToMeet: JSON.parse(wantToMeet),
  });
  return parsed.success ? parsed.data : null;
}

export async function getPrivateProfile(
  db: Queryable,
  provider: FieldKeyProvider,
  userId: string,
): Promise<PrivateProfile> {
  const { rows } = await db.query<{
    gender_encrypted: Buffer | null;
    orientation_encrypted: Buffer | null;
  }>('SELECT gender_encrypted, orientation_encrypted FROM profile_private WHERE user_id = $1', [
    userId,
  ]);
  const row = rows[0];
  if (!row) {
    return { gender: null, orientation: null };
  }
  return {
    gender: decryptOptional(
      provider,
      row.gender_encrypted,
      fieldContext('profile_private', 'gender', userId),
    ),
    orientation: decryptOptional(
      provider,
      row.orientation_encrypted,
      fieldContext('profile_private', 'orientation', userId),
    ),
  };
}

// Encrypted verification result, bound to its row. Used when a result arrives for a session that
// already has a row.
export function sealVerificationResult(
  provider: FieldKeyProvider,
  verificationId: string,
  result: string,
): Buffer {
  return encryptField(provider, result, fieldContext('verifications', 'result', verificationId));
}

export async function recordVerification(
  db: Queryable,
  provider: FieldKeyProvider,
  verification: NewVerification,
): Promise<string> {
  const id = randomUUID();
  await db.query(
    `INSERT INTO verifications (id, user_id, method, vendor_ref, result_encrypted, checked_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      id,
      verification.userId,
      verification.method,
      verification.vendorRef,
      sealVerificationResult(provider, id, verification.result),
      verification.checkedAt,
    ],
  );
  return id;
}

export async function getVerificationResult(
  db: Queryable,
  provider: FieldKeyProvider,
  verificationId: string,
): Promise<string | null> {
  const { rows } = await db.query<{ result_encrypted: Buffer | null }>(
    'SELECT result_encrypted FROM verifications WHERE id = $1',
    [verificationId],
  );
  return decryptOptional(
    provider,
    rows[0]?.result_encrypted ?? null,
    fieldContext('verifications', 'result', verificationId),
  );
}
