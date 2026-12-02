import { SignJWT, decodeJwt, decodeProtectedHeader } from 'jose';
import { describe, expect, it } from 'vitest';
import {
  SESSION_ALGORITHM,
  computeAccessExpiry,
  computeRenewalExpiry,
  isIssuedBeforeValidityMoment,
  issueAccessCredential,
  issueRenewalCredential,
  verifyAccessCredential,
  verifyRenewalCredential,
  type SessionCredentialSettings,
} from '#utils/session-credentials';

const SETTINGS: SessionCredentialSettings = {
  accessTokenSecret: 'access-secret-0123456789abcdefghijklmnopqrstuvwxyz',
  refreshTokenSecret: 'renewal-secret-0123456789abcdefghijklmnopqrstuvwxyz',
  accessTokenTtlSeconds: 900, // 15 minutes
  inactivityLimitSeconds: 7200, // 2 hours
  maxLifetimeSeconds: 86400, // 24 hours
};

const ADMIN_ID = '000000000000000000000001';
const OTHER_SECRET = 'some-other-secret-0123456789abcdefghijklmnopqrstuvwxyz';

const START = new Date('2026-03-10T12:00:00.000Z');
const at = (seconds: number, from = START): Date => new Date(from.getTime() + seconds * 1000);
const HOUR = 3600;
const encoder = new TextEncoder();

const base64Url = (value: object): string =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

/** Signs any claims with any algorithm and secret, as an attacker or a defective issuer would. */
const forge = (
  algorithm: string,
  secret: string,
  claims: Record<string, unknown>,
  { exp, iat }: { exp?: number; iat?: number } = {},
) => {
  const issued = iat ?? Math.floor(START.getTime() / 1000);
  const builder = new SignJWT({ ...claims })
    .setProtectedHeader({ alg: algorithm })
    .setSubject(ADMIN_ID)
    .setIssuedAt(issued)
    .setExpirationTime(exp ?? issued + 600);
  return builder.sign(encoder.encode(secret));
};

/** A credential with the algorithm "none": a header, a payload, and no signature. */
const unsecured = (claims: Record<string, unknown>): string =>
  `${base64Url({ alg: 'none', typ: 'JWT' })}.${base64Url(claims)}.`;

const startSeconds = Math.floor(START.getTime() / 1000);
const validClaims = { sub: ADMIN_ID, iat: startSeconds, exp: startSeconds + 600 };

describe('session credentials', () => {
  describe('expiry rules', () => {
    it('ends an access credential after the access lifetime', () => {
      expect(computeAccessExpiry(START, SETTINGS)).toEqual(at(15 * 60));
    });

    it('ends a renewal credential after the inactivity limit when the session is young', () => {
      expect(computeRenewalExpiry(START, START, SETTINGS)).toEqual(at(2 * HOUR));
    });

    it('moves the end forward on every renewal while the session start stays', () => {
      const secondRenewal = at(3 * HOUR);
      expect(computeRenewalExpiry(at(HOUR), START, SETTINGS)).toEqual(at(3 * HOUR));
      expect(computeRenewalExpiry(secondRenewal, START, SETTINGS)).toEqual(at(5 * HOUR));
    });

    it('caps the end at the maximum session length, whatever the activity', () => {
      // 23 hours in: inactivity would allow 25 hours, the maximum allows 24.
      expect(computeRenewalExpiry(at(23 * HOUR), START, SETTINGS)).toEqual(at(24 * HOUR));
      // 23 hours 59 minutes in: one minute left.
      expect(computeRenewalExpiry(at(24 * HOUR - 60), START, SETTINGS)).toEqual(at(24 * HOUR));
    });

    it('uses the inactivity limit when it is the earlier of the two', () => {
      // 21 hours in: inactivity ends at 23 hours, the maximum at 24 hours.
      expect(computeRenewalExpiry(at(21 * HOUR), START, SETTINGS)).toEqual(at(23 * HOUR));
    });

    it('works in whole seconds', () => {
      const withMilliseconds = at(0.789);
      expect(computeAccessExpiry(withMilliseconds, SETTINGS)).toEqual(at(15 * 60));
    });
  });

  describe('issuing', () => {
    it('signs an access credential with exactly the allowed claims', async () => {
      const issued = await issueAccessCredential({ adminId: ADMIN_ID, now: START }, SETTINGS);

      expect(decodeJwt(issued.value)).toEqual({
        sub: ADMIN_ID,
        iat: startSeconds,
        exp: startSeconds + 900,
      });
      expect(issued.issuedAt).toEqual(START);
      expect(issued.expiresAt).toEqual(at(900));
    });

    it('signs a renewal credential with exactly the allowed claims, including the session start', async () => {
      const issued = await issueRenewalCredential(
        { adminId: ADMIN_ID, now: at(HOUR), sessionStartedAt: START },
        SETTINGS,
      );

      expect(decodeJwt(issued.value)).toEqual({
        sub: ADMIN_ID,
        iat: startSeconds + HOUR,
        exp: startSeconds + 3 * HOUR,
        sst: startSeconds,
      });
      expect(issued.expiresAt).toEqual(at(3 * HOUR));
    });

    it('fixes the algorithm in the header of both credentials', async () => {
      const access = await issueAccessCredential({ adminId: ADMIN_ID, now: START }, SETTINGS);
      const renewal = await issueRenewalCredential(
        { adminId: ADMIN_ID, now: START, sessionStartedAt: START },
        SETTINGS,
      );

      expect(SESSION_ALGORITHM).toBe('HS256');
      expect(decodeProtectedHeader(access.value).alg).toBe('HS256');
      expect(decodeProtectedHeader(renewal.value).alg).toBe('HS256');
    });

    it('never writes a secret into a credential', async () => {
      const access = await issueAccessCredential({ adminId: ADMIN_ID, now: START }, SETTINGS);
      const renewal = await issueRenewalCredential(
        { adminId: ADMIN_ID, now: START, sessionStartedAt: START },
        SETTINGS,
      );

      for (const value of [access.value, renewal.value]) {
        expect(value).not.toContain(SETTINGS.accessTokenSecret);
        expect(value).not.toContain(SETTINGS.refreshTokenSecret);
      }
    });

    it('refuses to issue a renewal credential for a session past its maximum, without naming a secret', async () => {
      const issuing = issueRenewalCredential(
        { adminId: ADMIN_ID, now: at(24 * HOUR), sessionStartedAt: START },
        SETTINGS,
      );

      await expect(issuing).rejects.toThrow(RangeError);
      await expect(issuing).rejects.toThrow(/cannot be issued/);
      const error = await issuing.catch((caught: Error) => caught);
      expect(String((error as Error).message)).not.toContain(SETTINGS.refreshTokenSecret);
    });

    it('refuses to issue a renewal credential for a session that starts in the future', async () => {
      const issuing = issueRenewalCredential(
        { adminId: ADMIN_ID, now: START, sessionStartedAt: at(60) },
        SETTINGS,
      );
      await expect(issuing).rejects.toThrow(RangeError);
    });
  });

  describe('access credential verification', () => {
    it('accepts a credential it issued', async () => {
      const { value } = await issueAccessCredential({ adminId: ADMIN_ID, now: START }, SETTINGS);

      const result = await verifyAccessCredential(value, SETTINGS, at(60));

      expect(result).toEqual({
        isValid: true,
        claims: { adminId: ADMIN_ID, issuedAt: START, expiresAt: at(900) },
      });
    });

    it('accepts it one second before expiry and refuses it exactly at expiry', async () => {
      const { value } = await issueAccessCredential({ adminId: ADMIN_ID, now: START }, SETTINGS);

      expect((await verifyAccessCredential(value, SETTINGS, at(899))).isValid).toBe(true);
      expect(await verifyAccessCredential(value, SETTINGS, at(900))).toEqual({
        isValid: false,
        reason: 'expired',
      });
      expect(await verifyAccessCredential(value, SETTINGS, at(901))).toEqual({
        isValid: false,
        reason: 'expired',
      });
    });

    it('accepts a credential stamped slightly ahead of the verifying clock, and does not extend its life', async () => {
      // One server signs and checks, so skew is not expected. If a second of it ever occurs, the
      // credential still ends at its own issue time plus the lifetime, never later.
      const { value } = await issueAccessCredential({ adminId: ADMIN_ID, now: at(60) }, SETTINGS);
      expect((await verifyAccessCredential(value, SETTINGS, START)).isValid).toBe(true);
      expect((await verifyAccessCredential(value, SETTINGS, at(60 + 900))).isValid).toBe(false);
    });

    it('refuses a tampered credential: a payload changed to live longer', async () => {
      const { value } = await issueAccessCredential({ adminId: ADMIN_ID, now: START }, SETTINGS);
      const [header, , signature] = value.split('.');
      const longer = base64Url({ sub: ADMIN_ID, iat: startSeconds, exp: startSeconds + 10 * HOUR });

      const result = await verifyAccessCredential(
        `${header}.${longer}.${signature}`,
        SETTINGS,
        START,
      );

      expect(result).toEqual({ isValid: false, reason: 'invalid' });
    });

    it('refuses a tampered credential: a payload that names another admin', async () => {
      const { value } = await issueAccessCredential({ adminId: ADMIN_ID, now: START }, SETTINGS);
      const [header, , signature] = value.split('.');
      const other = base64Url({ ...validClaims, sub: 'someone-else', exp: startSeconds + 900 });

      expect(
        await verifyAccessCredential(`${header}.${other}.${signature}`, SETTINGS, START),
      ).toEqual({
        isValid: false,
        reason: 'invalid',
      });
    });

    it('refuses a credential with one character of the signature changed', async () => {
      const { value } = await issueAccessCredential({ adminId: ADMIN_ID, now: START }, SETTINGS);
      const last = value.slice(-1);
      const changed = `${value.slice(0, -1)}${last === 'A' ? 'B' : 'A'}`;

      expect(await verifyAccessCredential(changed, SETTINGS, START)).toEqual({
        isValid: false,
        reason: 'invalid',
      });
    });

    it('refuses a credential signed with the wrong secret', async () => {
      const value = await forge('HS256', OTHER_SECRET, {}, { exp: startSeconds + 600 });
      expect(await verifyAccessCredential(value, SETTINGS, START)).toEqual({
        isValid: false,
        reason: 'invalid',
      });
    });

    it('refuses a renewal credential presented as an access credential (separate secrets)', async () => {
      const renewal = await issueRenewalCredential(
        { adminId: ADMIN_ID, now: START, sessionStartedAt: START },
        SETTINGS,
      );
      expect(await verifyAccessCredential(renewal.value, SETTINGS, START)).toEqual({
        isValid: false,
        reason: 'invalid',
      });
    });

    it.each(['HS384', 'HS512'])(
      'refuses the wrong algorithm %s, even with the right secret',
      async (algorithm) => {
        const value = await forge(algorithm, SETTINGS.accessTokenSecret, {});
        expect(await verifyAccessCredential(value, SETTINGS, START)).toEqual({
          isValid: false,
          reason: 'invalid',
        });
      },
    );

    it('refuses the algorithm "none" with an empty signature', async () => {
      const value = unsecured(validClaims);
      expect(await verifyAccessCredential(value, SETTINGS, START)).toEqual({
        isValid: false,
        reason: 'invalid',
      });
    });

    it.each(['none', 'None', 'NONE', 'nOnE'])(
      'refuses the algorithm "%s" in any letter case',
      async (algorithm) => {
        const value = `${base64Url({ alg: algorithm, typ: 'JWT' })}.${base64Url(validClaims)}.`;
        expect(await verifyAccessCredential(value, SETTINGS, START)).toEqual({
          isValid: false,
          reason: 'invalid',
        });
      },
    );

    it('refuses a real credential whose header was rewritten to "none" with its signature kept', async () => {
      const { value } = await issueAccessCredential({ adminId: ADMIN_ID, now: START }, SETTINGS);
      const [, payload, signature] = value.split('.');
      const rewritten = `${base64Url({ alg: 'none', typ: 'JWT' })}.${payload}.${signature}`;

      expect(await verifyAccessCredential(rewritten, SETTINGS, START)).toEqual({
        isValid: false,
        reason: 'invalid',
      });
    });

    it('refuses a credential whose header was rewritten to another HMAC size', async () => {
      const { value } = await issueAccessCredential({ adminId: ADMIN_ID, now: START }, SETTINGS);
      const [, payload, signature] = value.split('.');
      const rewritten = `${base64Url({ alg: 'HS512', typ: 'JWT' })}.${payload}.${signature}`;

      expect(await verifyAccessCredential(rewritten, SETTINGS, START)).toEqual({
        isValid: false,
        reason: 'invalid',
      });
    });

    it.each(['', 'abc', 'a.b', 'a.b.c', '..', 'not a credential at all', '{}'])(
      'refuses the malformed value %j',
      async (value) => {
        expect(await verifyAccessCredential(value, SETTINGS, START)).toEqual({
          isValid: false,
          reason: 'invalid',
        });
      },
    );

    it('refuses a credential with a claim beyond the allowed ones', async () => {
      const value = await forge('HS256', SETTINGS.accessTokenSecret, { role: 'admin' });
      expect(await verifyAccessCredential(value, SETTINGS, START)).toEqual({
        isValid: false,
        reason: 'invalid',
      });
    });

    it('refuses an access credential that carries a session start', async () => {
      const value = await forge('HS256', SETTINGS.accessTokenSecret, { sst: startSeconds });
      expect(await verifyAccessCredential(value, SETTINGS, START)).toEqual({
        isValid: false,
        reason: 'invalid',
      });
    });

    it.each(['sub', 'iat', 'exp'])('refuses a credential without the claim %s', async (missing) => {
      const claims: Record<string, unknown> = { ...validClaims };
      delete claims[missing];
      const value = await new SignJWT(claims)
        .setProtectedHeader({ alg: 'HS256' })
        .sign(encoder.encode(SETTINGS.accessTokenSecret));

      expect(await verifyAccessCredential(value, SETTINGS, START)).toEqual({
        isValid: false,
        reason: 'invalid',
      });
    });

    it.each([
      ['an empty admin identifier', { ...validClaims, sub: '' }],
      ['a fractional expiry', { ...validClaims, exp: startSeconds + 600.5 }],
      ['an expiry before the issue time', { ...validClaims, exp: startSeconds - 1 }],
      ['an expiry equal to the issue time', { ...validClaims, exp: startSeconds }],
      ['a text expiry', { ...validClaims, exp: String(startSeconds + 600) }],
    ])('refuses a credential with %s', async (_label, claims) => {
      const value = await new SignJWT(claims as Record<string, unknown>)
        .setProtectedHeader({ alg: 'HS256' })
        .sign(encoder.encode(SETTINGS.accessTokenSecret));

      expect((await verifyAccessCredential(value, SETTINGS, START)).isValid).toBe(false);
    });

    it('applies a lifetime that was lowered after the credential was issued', async () => {
      const { value } = await issueAccessCredential({ adminId: ADMIN_ID, now: START }, SETTINGS);
      const shorter = { ...SETTINGS, accessTokenTtlSeconds: 300 };

      expect((await verifyAccessCredential(value, shorter, at(299))).isValid).toBe(true);
      expect(await verifyAccessCredential(value, shorter, at(300))).toEqual({
        isValid: false,
        reason: 'expired',
      });
    });
  });

  describe('renewal credential verification', () => {
    it('accepts a credential it issued and reports the session start', async () => {
      const { value } = await issueRenewalCredential(
        { adminId: ADMIN_ID, now: at(HOUR), sessionStartedAt: START },
        SETTINGS,
      );

      expect(await verifyRenewalCredential(value, SETTINGS, at(HOUR + 60))).toEqual({
        isValid: true,
        claims: {
          adminId: ADMIN_ID,
          issuedAt: at(HOUR),
          expiresAt: at(3 * HOUR),
          sessionStartedAt: START,
        },
      });
    });

    it('slides: accepts within the inactivity window and refuses exactly at its end', async () => {
      const { value } = await issueRenewalCredential(
        { adminId: ADMIN_ID, now: START, sessionStartedAt: START },
        SETTINGS,
      );

      expect((await verifyRenewalCredential(value, SETTINGS, at(2 * HOUR - 1))).isValid).toBe(true);
      expect(await verifyRenewalCredential(value, SETTINGS, at(2 * HOUR))).toEqual({
        isValid: false,
        reason: 'expired',
      });
    });

    it('slides: a renewal issued later lives later, from the new issue time', async () => {
      const first = await issueRenewalCredential(
        { adminId: ADMIN_ID, now: START, sessionStartedAt: START },
        SETTINGS,
      );
      const renewed = await issueRenewalCredential(
        { adminId: ADMIN_ID, now: at(90 * 60), sessionStartedAt: START },
        SETTINGS,
      );

      expect((await verifyRenewalCredential(first.value, SETTINGS, at(2 * HOUR))).isValid).toBe(
        false,
      );
      expect((await verifyRenewalCredential(renewed.value, SETTINGS, at(2 * HOUR))).isValid).toBe(
        true,
      );
    });

    it('caps at the maximum: the last renewal ends exactly at 24 hours after the start', async () => {
      const { value, expiresAt } = await issueRenewalCredential(
        { adminId: ADMIN_ID, now: at(23 * HOUR), sessionStartedAt: START },
        SETTINGS,
      );

      expect(expiresAt).toEqual(at(24 * HOUR));
      expect((await verifyRenewalCredential(value, SETTINGS, at(24 * HOUR - 1))).isValid).toBe(
        true,
      );
      expect(await verifyRenewalCredential(value, SETTINGS, at(24 * HOUR))).toEqual({
        isValid: false,
        reason: 'expired',
      });
    });

    it('refuses a credential after the maximum even when its stored expiry is later', async () => {
      // Signed by a defective issuer: an expiry 5 hours beyond the cap.
      const value = await forge(
        'HS256',
        SETTINGS.refreshTokenSecret,
        { sst: startSeconds },
        { iat: startSeconds + 23 * HOUR, exp: startSeconds + 29 * HOUR },
      );

      expect(await verifyRenewalCredential(value, SETTINGS, at(25 * HOUR))).toEqual({
        isValid: false,
        reason: 'past_maximum_lifetime',
      });
      // Before the cap its stored expiry is cut back to the cap.
      expect((await verifyRenewalCredential(value, SETTINGS, at(24 * HOUR - 1))).isValid).toBe(
        true,
      );
      expect((await verifyRenewalCredential(value, SETTINGS, at(24 * HOUR))).isValid).toBe(false);
    });

    it('applies a maximum that was lowered after the credential was issued', async () => {
      const { value } = await issueRenewalCredential(
        { adminId: ADMIN_ID, now: at(HOUR), sessionStartedAt: START },
        SETTINGS,
      );
      const shorter = { ...SETTINGS, maxLifetimeSeconds: 2 * HOUR };

      expect((await verifyRenewalCredential(value, shorter, at(2 * HOUR - 1))).isValid).toBe(true);
      expect(await verifyRenewalCredential(value, shorter, at(2 * HOUR))).toEqual({
        isValid: false,
        reason: 'past_maximum_lifetime',
      });
    });

    it('applies an inactivity limit that was lowered after the credential was issued', async () => {
      const { value } = await issueRenewalCredential(
        { adminId: ADMIN_ID, now: START, sessionStartedAt: START },
        SETTINGS,
      );
      const shorter = { ...SETTINGS, inactivityLimitSeconds: HOUR };

      expect((await verifyRenewalCredential(value, shorter, at(HOUR - 1))).isValid).toBe(true);
      expect(await verifyRenewalCredential(value, shorter, at(HOUR))).toEqual({
        isValid: false,
        reason: 'expired',
      });
    });

    it('refuses a tampered credential: a session start moved later to escape the cap', async () => {
      const { value } = await issueRenewalCredential(
        { adminId: ADMIN_ID, now: at(23 * HOUR), sessionStartedAt: START },
        SETTINGS,
      );
      const [header, , signature] = value.split('.');
      const moved = base64Url({
        sub: ADMIN_ID,
        iat: startSeconds + 23 * HOUR,
        exp: startSeconds + 25 * HOUR,
        sst: startSeconds + 23 * HOUR,
      });

      expect(
        await verifyRenewalCredential(
          `${header}.${moved}.${signature}`,
          SETTINGS,
          at(24 * HOUR + 60),
        ),
      ).toEqual({ isValid: false, reason: 'invalid' });
    });

    it('refuses a credential signed with the wrong secret', async () => {
      const value = await forge('HS256', OTHER_SECRET, { sst: startSeconds });
      expect(await verifyRenewalCredential(value, SETTINGS, START)).toEqual({
        isValid: false,
        reason: 'invalid',
      });
    });

    it('refuses an access credential presented as a renewal credential (separate secrets)', async () => {
      const access = await issueAccessCredential({ adminId: ADMIN_ID, now: START }, SETTINGS);
      expect(await verifyRenewalCredential(access.value, SETTINGS, START)).toEqual({
        isValid: false,
        reason: 'invalid',
      });
    });

    it('refuses a credential signed with the access secret even when it has the renewal claims', async () => {
      const value = await forge('HS256', SETTINGS.accessTokenSecret, { sst: startSeconds });
      expect((await verifyRenewalCredential(value, SETTINGS, START)).isValid).toBe(false);
    });

    it.each(['HS384', 'HS512'])(
      'refuses the wrong algorithm %s, even with the right secret',
      async (algorithm) => {
        const value = await forge(algorithm, SETTINGS.refreshTokenSecret, { sst: startSeconds });
        expect((await verifyRenewalCredential(value, SETTINGS, START)).isValid).toBe(false);
      },
    );

    it('refuses the algorithm "none"', async () => {
      const value = unsecured({ ...validClaims, sst: startSeconds });
      expect(await verifyRenewalCredential(value, SETTINGS, START)).toEqual({
        isValid: false,
        reason: 'invalid',
      });
    });

    it('refuses a renewal credential without a session start', async () => {
      const value = await forge('HS256', SETTINGS.refreshTokenSecret, {});
      expect((await verifyRenewalCredential(value, SETTINGS, START)).isValid).toBe(false);
    });

    it.each([
      ['a session start after the issue time', startSeconds + 60],
      ['a fractional session start', startSeconds - 0.5],
      ['a zero session start', 0],
      ['a text session start', String(startSeconds)],
    ])('refuses a credential with %s', async (_label, sst) => {
      const value = await forge('HS256', SETTINGS.refreshTokenSecret, { sst });
      expect((await verifyRenewalCredential(value, SETTINGS, START)).isValid).toBe(false);
    });

    it('refuses a credential with a claim beyond the allowed ones', async () => {
      const value = await forge('HS256', SETTINGS.refreshTokenSecret, {
        sst: startSeconds,
        role: 'admin',
      });
      expect((await verifyRenewalCredential(value, SETTINGS, START)).isValid).toBe(false);
    });

    it.each(['', 'abc', 'a.b.c', '..'])('refuses the malformed value %j', async (value) => {
      expect(await verifyRenewalCredential(value, SETTINGS, START)).toEqual({
        isValid: false,
        reason: 'invalid',
      });
    });
  });

  describe('validity moment', () => {
    const validFrom = new Date('2026-03-10T12:00:00.000Z');

    it('refuses a credential issued before the moment', () => {
      expect(isIssuedBeforeValidityMoment(new Date('2026-03-10T11:59:59.000Z'), validFrom)).toBe(
        true,
      );
    });

    it('accepts a credential issued at exactly the moment (decision: equal is valid)', () => {
      expect(isIssuedBeforeValidityMoment(new Date('2026-03-10T12:00:00.000Z'), validFrom)).toBe(
        false,
      );
    });

    it('accepts a credential issued after the moment', () => {
      expect(isIssuedBeforeValidityMoment(new Date('2026-03-10T12:00:01.000Z'), validFrom)).toBe(
        false,
      );
    });

    it('compares in whole seconds: a moment with milliseconds still accepts the same second', () => {
      // The credential's issue time is stored as 12:00:00. The moment was 12:00:00.999. Both are the
      // same second, so the credential that password change issues right after moving the moment works.
      const moment = new Date('2026-03-10T12:00:00.999Z');
      expect(isIssuedBeforeValidityMoment(new Date('2026-03-10T12:00:00.000Z'), moment)).toBe(
        false,
      );
    });

    it('refuses the second before a moment that has milliseconds', () => {
      const moment = new Date('2026-03-10T12:00:00.001Z');
      expect(isIssuedBeforeValidityMoment(new Date('2026-03-10T11:59:59.000Z'), moment)).toBe(true);
    });

    it('treats a credential issued by this module as valid when the moment was taken just before it', async () => {
      // The password-change order: move the moment, then issue. Same instant, milliseconds apart.
      const moment = new Date('2026-03-10T12:00:00.123Z');
      const issued = await issueAccessCredential(
        { adminId: ADMIN_ID, now: new Date('2026-03-10T12:00:00.456Z') },
        SETTINGS,
      );
      expect(isIssuedBeforeValidityMoment(issued.issuedAt, moment)).toBe(false);
    });

    it('refuses a credential issued in the second before a moment that moved to a later second', async () => {
      const issued = await issueAccessCredential(
        { adminId: ADMIN_ID, now: new Date('2026-03-10T11:59:59.900Z') },
        SETTINGS,
      );
      const moment = new Date('2026-03-10T12:00:00.100Z');
      expect(isIssuedBeforeValidityMoment(issued.issuedAt, moment)).toBe(true);
    });

    it('uses the issue time and not the session start: a renewed credential of an older session passes', async () => {
      const moment = at(HOUR);
      const renewed = await issueRenewalCredential(
        { adminId: ADMIN_ID, now: at(HOUR), sessionStartedAt: START },
        SETTINGS,
      );
      const verified = await verifyRenewalCredential(renewed.value, SETTINGS, at(HOUR));

      expect(verified.isValid).toBe(true);
      if (verified.isValid) {
        expect(isIssuedBeforeValidityMoment(verified.claims.issuedAt, moment)).toBe(false);
        expect(verified.claims.sessionStartedAt.getTime()).toBeLessThan(moment.getTime());
      }
    });
  });
});
