const KEY_BYTES = 32;

// Reads a 32-byte base64 key from configuration. The public local-development key in
// .env.example works everywhere except production.
export function parseBase64Key(
  name: string,
  value: string | undefined,
  devKey: string,
  nodeEnv: string | undefined,
): Buffer {
  if (!value) {
    throw new Error(`${name} is not set. Generate one with: openssl rand -base64 32`);
  }
  const trimmed = value.trim();
  const key = Buffer.from(trimmed, 'base64');
  if (key.length !== KEY_BYTES || key.toString('base64') !== trimmed) {
    throw new Error(`${name} must be 32 random bytes, base64 encoded.`);
  }
  if (nodeEnv === 'production' && trimmed === devKey) {
    throw new Error(`The local development ${name} must not be used in production.`);
  }
  return key;
}
