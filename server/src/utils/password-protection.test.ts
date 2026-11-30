import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { argon2i, argon2id, hash as argon2Hash } from 'argon2';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ARGON2_PARAMETERS,
  ARGON2_VERSION,
  PASSWORD_MIN_LENGTH,
  checkPasswordPolicy,
  hashPassword,
  passwordNeedsRehash,
  verifyPassword,
} from '#utils/password-protection';
import { createMemoryLogger } from '../../test/memory-logger.js';

// The real library runs in every test. It is wrapped only so that a test can see whether the
// policy started a hash, which it must not do for a password that is too short.
vi.mock('argon2', async (importOriginal) => {
  const actual = await importOriginal<typeof import('argon2')>();
  return { ...actual, hash: vi.fn(actual.hash), verify: vi.fn(actual.verify) };
});

const PASSWORD = 'correct horse battery staple';
const OTHER_PASSWORD = 'a different long passphrase';
const CANARY = 'PLAINTEXT_PASSWORD_CANARY_8f3a91';

/** Cheaper than the current parameters in every dimension, so tests that need an old hash stay fast. */
const OLD_PARAMETERS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

const oldHash = (password: string, overrides: Record<string, unknown> = {}) =>
  argon2Hash(password, { type: argon2id, ...OLD_PARAMETERS, ...overrides });

describe('password protection', () => {
  beforeEach(async () => {
    const { hash, verify } = await import('argon2');
    vi.mocked(hash).mockClear();
    vi.mocked(verify).mockClear();
  });

  describe('hashing', () => {
    it('creates an Argon2id hash that stores every parameter', async () => {
      const stored = await hashPassword(PASSWORD);

      const [empty, algorithm, version, parameters, salt, digest, ...rest] = stored.split('$');
      expect(empty).toBe('');
      expect(algorithm).toBe('argon2id');
      expect(version).toBe(`v=${ARGON2_VERSION}`);
      expect(parameters).toBe(
        `m=${ARGON2_PARAMETERS.memoryCost},t=${ARGON2_PARAMETERS.timeCost},p=${ARGON2_PARAMETERS.parallelism}`,
      );
      expect(Buffer.from(salt ?? '', 'base64')).toHaveLength(ARGON2_PARAMETERS.saltLength);
      expect(Buffer.from(digest ?? '', 'base64')).toHaveLength(ARGON2_PARAMETERS.hashLength);
      expect(rest).toEqual([]);
    });

    it('does not store the password', async () => {
      const stored = await hashPassword(PASSWORD);

      expect(stored).not.toBe(PASSWORD);
      expect(stored).not.toContain(PASSWORD);
    });

    it('gives a different hash and salt for the same password, because of the salt', async () => {
      const first = await hashPassword(PASSWORD);
      const second = await hashPassword(PASSWORD);

      expect(first).not.toBe(second);
      expect(first.split('$')[4]).not.toBe(second.split('$')[4]);
      expect((await verifyPassword(first, PASSWORD)).isValid).toBe(true);
      expect((await verifyPassword(second, PASSWORD)).isValid).toBe(true);
    });

    it('uses parameters at or above the OWASP minimum for Argon2id', () => {
      expect(ARGON2_PARAMETERS.memoryCost).toBeGreaterThanOrEqual(19456);
      expect(ARGON2_PARAMETERS.timeCost).toBeGreaterThanOrEqual(2);
      expect(ARGON2_PARAMETERS.parallelism).toBeGreaterThanOrEqual(1);
    });
  });

  describe('verification', () => {
    it('succeeds for the correct password', async () => {
      const stored = await hashPassword(PASSWORD);

      expect(await verifyPassword(stored, PASSWORD)).toEqual({ isValid: true, needsRehash: false });
    });

    it('fails for a wrong password', async () => {
      const stored = await hashPassword(PASSWORD);

      expect(await verifyPassword(stored, OTHER_PASSWORD)).toEqual({
        isValid: false,
        needsRehash: false,
      });
    });

    it('fails for a password that differs only in letter case or by one character', async () => {
      const stored = await hashPassword(PASSWORD);

      expect((await verifyPassword(stored, PASSWORD.toUpperCase())).isValid).toBe(false);
      expect((await verifyPassword(stored, `${PASSWORD}.`)).isValid).toBe(false);
      expect((await verifyPassword(stored, PASSWORD.slice(0, -1))).isValid).toBe(false);
      expect((await verifyPassword(stored, '')).isValid).toBe(false);
    });

    it('fails, without an error, for a stored value that is not an Argon2id hash', async () => {
      const argon2iHash = await argon2Hash(PASSWORD, { type: argon2i, ...OLD_PARAMETERS });
      const stored = [
        '',
        PASSWORD,
        'plain text',
        '$argon2id$v=19$m=65536,t=3,p=4$not-base64!$also-not',
        '$scrypt$ln=17,r=8,p=1$c2FsdA$aGFzaA',
        argon2iHash,
      ];

      for (const value of stored) {
        expect(await verifyPassword(value, PASSWORD)).toEqual({
          isValid: false,
          needsRehash: false,
        });
      }
    });

    it('leaves the comparison of the two results to the library, in constant time', () => {
      // `verify` hashes again with the stored salt and parameters, then compares with
      // `crypto.timingSafeEqual`. This guards against a library upgrade that changes that.
      const libraryPath = createRequire(import.meta.url).resolve('argon2');
      const source = readFileSync(libraryPath, 'utf8');

      expect(source).toMatch(/timingSafeEqual\(expected, actual\)/);
    });
  });

  describe('policy', () => {
    it('fails a password shorter than the minimum length', async () => {
      const result = await checkPasswordPolicy('a'.repeat(PASSWORD_MIN_LENGTH - 1));

      expect(result).toMatchObject({ isAcceptable: false, code: 'PASSWORD_TOO_WEAK' });
      expect(result).toHaveProperty('message', expect.stringContaining(`${PASSWORD_MIN_LENGTH}`));
    });

    it('accepts a password of exactly the minimum length', async () => {
      expect(PASSWORD_MIN_LENGTH).toBe(12);
      expect(await checkPasswordPolicy('a'.repeat(PASSWORD_MIN_LENGTH))).toEqual({
        isAcceptable: true,
      });
    });

    it('accepts a valid password', async () => {
      expect(await checkPasswordPolicy(PASSWORD)).toEqual({ isAcceptable: true });
    });

    it('counts characters, not code units, and does not trim', async () => {
      expect(await checkPasswordPolicy('😀'.repeat(PASSWORD_MIN_LENGTH))).toEqual({
        isAcceptable: true,
      });
      expect(await checkPasswordPolicy('😀'.repeat(PASSWORD_MIN_LENGTH - 1))).toMatchObject({
        code: 'PASSWORD_TOO_WEAK',
      });
      expect(await checkPasswordPolicy(' '.repeat(PASSWORD_MIN_LENGTH))).toEqual({
        isAcceptable: true,
      });
      expect(await checkPasswordPolicy('')).toMatchObject({ code: 'PASSWORD_TOO_WEAK' });
    });

    it('fails a new password that is the same as the current password', async () => {
      const current = await hashPassword(PASSWORD);

      const result = await checkPasswordPolicy(PASSWORD, { currentPasswordHash: current });

      expect(result).toMatchObject({ isAcceptable: false, code: 'PASSWORD_UNCHANGED' });
    });

    it('accepts a new password that differs from the current password', async () => {
      const current = await hashPassword(PASSWORD);

      expect(await checkPasswordPolicy(OTHER_PASSWORD, { currentPasswordHash: current })).toEqual({
        isAcceptable: true,
      });
    });

    it('checks the length before any hashing', async () => {
      const { hash, verify } = await import('argon2');
      const current = await oldHash(PASSWORD);
      vi.mocked(hash).mockClear();
      vi.mocked(verify).mockClear();

      const result = await checkPasswordPolicy('short', { currentPasswordHash: current });

      expect(result).toMatchObject({ isAcceptable: false, code: 'PASSWORD_TOO_WEAK' });
      expect(hash).not.toHaveBeenCalled();
      expect(verify).not.toHaveBeenCalled();
    });

    it('reports a too-short password as too weak even when it equals the current one', async () => {
      const short = 'short-pass';
      const current = await oldHash(short);

      expect(await checkPasswordPolicy(short, { currentPasswordHash: current })).toMatchObject({
        code: 'PASSWORD_TOO_WEAK',
      });
    });
  });

  describe('rehash detection', () => {
    it('does not require a rehash for the current parameters', async () => {
      expect(passwordNeedsRehash(await hashPassword(PASSWORD))).toBe(false);
    });

    it('requires a rehash for older parameters, in each dimension', async () => {
      const olderMemory = await oldHash(PASSWORD, {
        memoryCost: ARGON2_PARAMETERS.memoryCost / 2,
        timeCost: ARGON2_PARAMETERS.timeCost,
        parallelism: ARGON2_PARAMETERS.parallelism,
      });
      const fewerPasses = await oldHash(PASSWORD, {
        memoryCost: ARGON2_PARAMETERS.memoryCost,
        timeCost: ARGON2_PARAMETERS.timeCost - 1,
        parallelism: ARGON2_PARAMETERS.parallelism,
      });
      const fewerLanes = await oldHash(PASSWORD, {
        memoryCost: ARGON2_PARAMETERS.memoryCost,
        timeCost: ARGON2_PARAMETERS.timeCost,
        parallelism: ARGON2_PARAMETERS.parallelism - 1,
      });

      expect(passwordNeedsRehash(await oldHash(PASSWORD))).toBe(true);
      expect(passwordNeedsRehash(olderMemory)).toBe(true);
      expect(passwordNeedsRehash(fewerPasses)).toBe(true);
      expect(passwordNeedsRehash(fewerLanes)).toBe(true);
    });

    it('requires a rehash for an older Argon2 version', async () => {
      expect(passwordNeedsRehash(await oldHash(PASSWORD, { version: 0x10 }))).toBe(true);
    });

    it('requires a rehash for another algorithm or an unreadable value', async () => {
      const argon2iHash = await argon2Hash(PASSWORD, { type: argon2i, ...OLD_PARAMETERS });

      expect(passwordNeedsRehash(argon2iHash)).toBe(true);
      expect(passwordNeedsRehash('$scrypt$ln=17,r=8,p=1$c2FsdA$aGFzaA')).toBe(true);
      expect(passwordNeedsRehash('not a hash')).toBe(true);
      expect(passwordNeedsRehash('')).toBe(true);
    });

    it('does not require a rehash for parameters stronger than the current ones', async () => {
      const stronger = await oldHash(PASSWORD, {
        memoryCost: ARGON2_PARAMETERS.memoryCost * 2,
        timeCost: ARGON2_PARAMETERS.timeCost + 1,
        parallelism: ARGON2_PARAMETERS.parallelism,
      });

      expect(passwordNeedsRehash(stronger)).toBe(false);
    });

    it('reports the need after a correct password only, and still verifies an old hash', async () => {
      const stored = await oldHash(PASSWORD);

      expect(await verifyPassword(stored, PASSWORD)).toEqual({ isValid: true, needsRehash: true });
      expect(await verifyPassword(stored, OTHER_PASSWORD)).toEqual({
        isValid: false,
        needsRehash: false,
      });
    });

    it('gives a hash that no longer needs a rehash after the upgrade', async () => {
      const stored = await oldHash(PASSWORD);
      const { isValid, needsRehash } = await verifyPassword(stored, PASSWORD);

      const upgraded = isValid && needsRehash ? await hashPassword(PASSWORD) : stored;

      expect(passwordNeedsRehash(upgraded)).toBe(false);
      expect((await verifyPassword(upgraded, PASSWORD)).isValid).toBe(true);
    });
  });

  describe('security canary', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('never puts the plaintext password in the stored hash', async () => {
      const stored = await hashPassword(CANARY);
      const alsoOld = await oldHash(CANARY);

      expect(stored).not.toContain(CANARY);
      expect(Buffer.from(stored).toString('base64')).not.toContain(
        Buffer.from(CANARY).toString('base64'),
      );
      expect(alsoOld).not.toContain(CANARY);
    });

    it('never writes the plaintext password to any log or output stream', async () => {
      const { logger, output } = createMemoryLogger();
      const written: string[] = [];
      const capture = (chunk: unknown) => {
        written.push(String(chunk));
        return true;
      };
      vi.spyOn(process.stdout, 'write').mockImplementation(capture);
      vi.spyOn(process.stderr, 'write').mockImplementation(capture);
      for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
        vi.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
          written.push(parts.map(String).join(' '));
        });
      }

      const current = await hashPassword(`${CANARY}-current`);
      const policy = await checkPasswordPolicy(CANARY, { currentPasswordHash: current });
      const tooShort = await checkPasswordPolicy(CANARY.slice(0, 5));
      const stored = await hashPassword(CANARY);
      const right = await verifyPassword(stored, CANARY);
      const wrong = await verifyPassword(stored, `${CANARY}x`);
      const unreadable = await verifyPassword(CANARY, CANARY);
      logger.info('password_operations_finished', { policy, tooShort, right, wrong, unreadable });

      expect(written.join('\n')).not.toContain(CANARY);
      expect(output()).not.toContain(CANARY);
      expect(JSON.stringify({ policy, tooShort, right, wrong, unreadable })).not.toContain(CANARY);
    });
  });
});
