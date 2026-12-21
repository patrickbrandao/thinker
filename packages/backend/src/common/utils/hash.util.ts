import { createHmac, randomBytes, scrypt, scryptSync, timingSafeEqual } from 'crypto';

/** @deprecated Static salt used by legacy hashes — only for backward-compat verification. */
// Frozen: matches the salt the HashApiKeys migration used for pre-existing keys.
const LEGACY_SALT = 'manifest-api-key-salt';
const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
const HMAC_V2_PREFIX = 'hmac256:';

function scryptAsync(input: string, salt: string | Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(input, salt, KEY_LENGTH, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

function verifyHmacV2(input: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'hmac256') return false;
  const [, saltHex, hashHex] = parts;
  if (
    saltHex.length < 32 ||
    saltHex.length % 2 !== 0 ||
    !/^[0-9a-fA-F]+$/.test(saltHex) ||
    !/^[0-9a-fA-F]{64}$/.test(hashHex)
  ) {
    return false;
  }
  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(hashHex, 'hex');
  const actual = createHmac('sha256', salt).update(input, 'utf8').digest();
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * Fast versioned hash for high-entropy random API keys (256-bit `thk_*` / `tka_*`).
 * Uses per-key random 128-bit salt + HMAC-SHA256 (`hmac256:<salt_hex>:<digest_hex>`)
 * so minting and verifying API keys never blocks the Node event loop.
 */
export function hashKeyFast(input: string): string {
  const salt = randomBytes(SALT_LENGTH);
  const digest = createHmac('sha256', salt).update(input, 'utf8').digest('hex');
  return `${HMAC_V2_PREFIX}${salt.toString('hex')}:${digest}`;
}

/**
 * Hash an API key with a per-key random salt (legacy scrypt format `salt_hex:hash_hex`).
 * Prefer {@link hashKeyFast} on request paths.
 */
export function hashKey(input: string): string {
  const salt = randomBytes(SALT_LENGTH);
  const hash = scryptSync(input, salt, KEY_LENGTH);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

/**
 * Synchronous API key verification. Supports versioned `hmac256:<salt>:<hash>`,
 * `salt_hex:hash_hex` (scrypt), and legacy 64-char hex (static-salt scrypt).
 * Prefer {@link verifyKeyAsync} on request paths so legacy scrypt hashes run
 * off the Node event loop.
 */
export function verifyKey(input: string, storedHash: string): boolean {
  if (storedHash.startsWith(HMAC_V2_PREFIX)) {
    return verifyHmacV2(input, storedHash);
  }
  if (storedHash.includes(':')) {
    const [saltHex, hashHex] = storedHash.split(':');
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    if (expected.length !== KEY_LENGTH) return false;
    const actual = scryptSync(input, salt, KEY_LENGTH);
    return timingSafeEqual(actual, expected);
  }
  // Legacy: static salt, 64-char hex hash — use timing-safe comparison
  if (!/^[0-9a-fA-F]{64}$/.test(storedHash)) return false;
  const legacyHashBuf = scryptSync(input, LEGACY_SALT, KEY_LENGTH);
  const storedBuf = Buffer.from(storedHash, 'hex');
  return timingSafeEqual(legacyHashBuf, storedBuf);
}

/**
 * Non-blocking API key verification for request paths:
 * - `hmac256:` hashes verify in microseconds with constant-time HMAC-SHA256.
 * - Legacy scrypt hashes run on libuv's threadpool via `crypto.scrypt` so
 *   cache misses never stall the event loop.
 */
export async function verifyKeyAsync(input: string, storedHash: string): Promise<boolean> {
  if (storedHash.startsWith(HMAC_V2_PREFIX)) {
    return verifyHmacV2(input, storedHash);
  }
  if (storedHash.includes(':')) {
    const [saltHex, hashHex] = storedHash.split(':');
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    if (expected.length !== KEY_LENGTH) return false;
    const actual = await scryptAsync(input, salt);
    return timingSafeEqual(actual, expected);
  }
  if (!/^[0-9a-fA-F]{64}$/.test(storedHash)) return false;
  const legacyHashBuf = await scryptAsync(input, LEGACY_SALT);
  const storedBuf = Buffer.from(storedHash, 'hex');
  return timingSafeEqual(legacyHashBuf, storedBuf);
}

export function keyPrefix(key: string): string {
  return key.substring(0, 12);
}
