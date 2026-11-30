import { randomBytes } from 'node:crypto';
import { argon2id, hash, verify } from 'argon2';
import type { ValidationDetailCode } from '#utils/application-error';

/**
 * Password protection (TD-026, SA-9): Argon2id hashing, constant-time verification, rehash
 * detection, and the password policy of FR-VAL-013.
 *
 * Nothing here reads, writes, or logs a password. Each function receives the password it needs,
 * returns a result, and keeps nothing. The stored value is the standard encoded form
 * `$argon2id$v=19$m=65536,t=3,p=4$<salt>$<hash>`, which carries the algorithm, version, cost
 * parameters, salt, and hash, so the cost can be raised later and old hashes still verify.
 */

/** FR-VAL-013: a password has at least this many characters. */
export const PASSWORD_MIN_LENGTH = 12;

/** The Argon2 version this module writes, 0x13 (19). Older hashes are replaced at the next sign-in. */
export const ARGON2_VERSION = 0x13;

/**
 * The cost parameters of every new hash. They follow RFC 9106 Section 4, the "memory-constrained"
 * recommendation (64 MiB, 3 passes, 4 lanes), which is above the OWASP Password Storage Cheat
 * Sheet minimum for Argon2id (19 MiB, 2 passes, 1 lane) in every dimension. The time they take is
 * tuned to a few hundred milliseconds on the production host and re-checked in M6.4.
 *
 * Raising a value here is how the cost is upgraded: `passwordNeedsRehash` then reports every
 * stored hash made with less.
 */
export const ARGON2_PARAMETERS = {
  /** Memory in KiB. 65536 is 64 MiB. */
  memoryCost: 65536,
  /** Number of passes over the memory. */
  timeCost: 3,
  /** Number of lanes. */
  parallelism: 4,
  /** Length of the hash in bytes. */
  hashLength: 32,
  /** Length of the random salt in bytes. A new salt is generated for every hash. */
  saltLength: 16,
} as const;

export type PasswordPolicyFailureCode = Extract<
  ValidationDetailCode,
  'PASSWORD_TOO_WEAK' | 'PASSWORD_UNCHANGED'
>;

/** The outcome of the password policy. A failure carries the detail code of API_DESIGN.md 8.4. */
export type PasswordPolicyResult =
  | { isAcceptable: true }
  | { isAcceptable: false; code: PasswordPolicyFailureCode; message: string };

export interface PasswordVerification {
  /** Whether the password matches the stored hash. */
  isValid: boolean;
  /**
   * Whether the stored hash was made with weaker parameters than the current ones. It is only ever
   * true after a correct password, since only then is there a password to hash again.
   */
  needsRehash: boolean;
}

export interface PasswordPolicyOptions {
  /**
   * The stored hash of the current password. When given, a new password that matches it fails
   * with `PASSWORD_UNCHANGED`. The current password itself is never needed or compared as text.
   */
  currentPasswordHash?: string;
}

const POLICY_MESSAGES: Record<PasswordPolicyFailureCode, string> = {
  PASSWORD_TOO_WEAK: `The password must have at least ${PASSWORD_MIN_LENGTH} characters.`,
  PASSWORD_UNCHANGED: 'The new password must be different from the current password.',
};

/** What this module reads back from a stored hash. */
interface StoredHashParameters {
  version: number;
  memoryCost: number;
  timeCost: number;
  parallelism: number;
  saltLength: number;
  hashLength: number;
}

const ENCODED_ARGON2ID =
  /^\$argon2id\$v=(\d+)\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

/**
 * Reads the parameters out of a stored value, or returns `null` when the value is not an Argon2id
 * hash in the form this module writes. A value of another algorithm is `null` too: this module
 * never accepts one silently (TD-026).
 */
function readStoredParameters(storedHash: string): StoredHashParameters | null {
  const match = ENCODED_ARGON2ID.exec(storedHash);
  if (match === null) return null;
  const [, version, memoryCost, timeCost, parallelism, salt, digest] = match;
  const parameters = {
    version: Number(version),
    memoryCost: Number(memoryCost),
    timeCost: Number(timeCost),
    parallelism: Number(parallelism),
    saltLength: Buffer.from(salt, 'base64').length,
    hashLength: Buffer.from(digest, 'base64').length,
  };
  return Object.values(parameters).every(Number.isSafeInteger) ? parameters : null;
}

/**
 * Checks a new password against the policy (FR-VAL-013). The length is counted in characters, so
 * one character outside the basic range, such as an emoji, counts once. Spaces count and nothing
 * is trimmed: the password is used exactly as typed.
 *
 * The length check runs first and needs no hashing. The "different from the current password"
 * check, which does need it, runs only for a password that is long enough.
 */
export async function checkPasswordPolicy(
  newPassword: string,
  options: PasswordPolicyOptions = {},
): Promise<PasswordPolicyResult> {
  if ([...newPassword].length < PASSWORD_MIN_LENGTH) {
    return fail('PASSWORD_TOO_WEAK');
  }
  const { currentPasswordHash } = options;
  if (currentPasswordHash !== undefined) {
    const { isValid } = await verifyPassword(currentPasswordHash, newPassword);
    if (isValid) return fail('PASSWORD_UNCHANGED');
  }
  return { isAcceptable: true };
}

function fail(code: PasswordPolicyFailureCode): PasswordPolicyResult {
  return { isAcceptable: false, code, message: POLICY_MESSAGES[code] };
}

/**
 * Protects a password for storage. Each call uses a new random salt, so the same password never
 * gives the same value twice. The caller applies the policy first (`checkPasswordPolicy`).
 */
export async function hashPassword(password: string): Promise<string> {
  return hash(password, {
    type: argon2id,
    version: ARGON2_VERSION,
    memoryCost: ARGON2_PARAMETERS.memoryCost,
    timeCost: ARGON2_PARAMETERS.timeCost,
    parallelism: ARGON2_PARAMETERS.parallelism,
    hashLength: ARGON2_PARAMETERS.hashLength,
    salt: randomBytes(ARGON2_PARAMETERS.saltLength),
  });
}

/**
 * Whether a stored hash was made with weaker parameters than the current ones, in any dimension:
 * an older version, less memory, fewer passes, fewer lanes, a shorter salt, or a shorter hash.
 * A stored value that is not an Argon2id hash in the written form also needs one, since it cannot
 * be used as it is.
 */
export function passwordNeedsRehash(storedHash: string): boolean {
  const stored = readStoredParameters(storedHash);
  if (stored === null) return true;
  return (
    stored.version < ARGON2_VERSION ||
    stored.memoryCost < ARGON2_PARAMETERS.memoryCost ||
    stored.timeCost < ARGON2_PARAMETERS.timeCost ||
    stored.parallelism < ARGON2_PARAMETERS.parallelism ||
    stored.saltLength < ARGON2_PARAMETERS.saltLength ||
    stored.hashLength < ARGON2_PARAMETERS.hashLength
  );
}

/**
 * Checks a password against a stored hash. The hash is computed again from the password with the
 * stored salt and parameters, and the two results are compared in constant time by the Argon2
 * library (`crypto.timingSafeEqual`). No text comparison of a password or hash takes place here.
 *
 * A stored value that is not an Argon2id hash is a failure, never an error and never a fallback to
 * another algorithm. A failure of the library itself, such as running out of memory, is not hidden
 * as a wrong password: it is thrown.
 */
export async function verifyPassword(
  storedHash: string,
  password: string,
): Promise<PasswordVerification> {
  if (readStoredParameters(storedHash) === null) {
    return { isValid: false, needsRehash: false };
  }
  const isValid = await verify(storedHash, password);
  return { isValid, needsRehash: isValid && passwordNeedsRehash(storedHash) };
}
