import { jwtVerify, SignJWT, type JWTPayload } from 'jose';

/**
 * Session credentials (TD-015, TD-016, ADR-11): the signing and checking of the access credential
 * and the renewal credential, the expiry rules, and the validity-moment check.
 *
 * These are primitives only. Nothing here reads a request, reads the User, writes a cookie, or
 * writes a log entry. Each function receives what it needs, returns a result, and keeps nothing,
 * so the sign-in, renewal, guard, and sign-out of later milestones share one set of rules.
 *
 * A credential is a signed JSON Web Token. The library is `jose` (TD-015), which has no
 * dependencies of its own. Every credential is signed and checked with:
 *
 * - **One fixed algorithm.** HS256 is named here and passed to every check. The algorithm written
 *   inside a credential is never used to choose how to check it, so "none", a different HMAC
 *   size, and every key-confusion trick are refused before any signature is compared.
 * - **A secret per credential type.** The access credential and the renewal credential are signed
 *   with different secrets (configuration refuses to start with equal ones), so a credential of
 *   one type can never be accepted as the other.
 * - **Only the claims TD-015 allows.** The admin identifier (`sub`), the issue time (`iat`), the
 *   expiry (`exp`), and for the renewal credential the session start time (`sst`). A credential
 *   with any other claim, or with a claim missing, is refused.
 *
 * Time is counted in whole seconds, because that is what a credential stores. Every function
 * that needs "now" takes it as a value, so tests control the clock and nothing reads it twice.
 */

/** The one algorithm that credentials are signed and checked with. */
export const SESSION_ALGORITHM = 'HS256';

/**
 * The lifetimes and secrets this module needs. The names match `SessionConfig` of the
 * configuration module, so `config.session` can be passed as it is. They are written out here
 * because a shared utility does not import the configuration layer.
 */
export interface SessionCredentialSettings {
  /** Secret. Signs and checks the access credential only. */
  readonly accessTokenSecret: string;
  /** Secret. Signs and checks the renewal credential only. */
  readonly refreshTokenSecret: string;
  /** How long an access credential lasts. TD-016: 15 minutes. */
  readonly accessTokenTtlSeconds: number;
  /** How long a renewal credential lasts after it was issued. TD-016: 2 hours. */
  readonly inactivityLimitSeconds: number;
  /** How long a session lasts after it began, however active it is. TD-016: 24 hours. */
  readonly maxLifetimeSeconds: number;
}

/** What a verified access credential says. */
export interface AccessClaims {
  /** The Admin's identifier. */
  readonly adminId: string;
  readonly issuedAt: Date;
  readonly expiresAt: Date;
}

/** What a verified renewal credential says. */
export interface RenewalClaims extends AccessClaims {
  /** When the session began at sign-in. It never changes across renewals. */
  readonly sessionStartedAt: Date;
}

/** A credential just signed: the value to place in a cookie, and the times it carries. */
export interface IssuedCredential {
  readonly value: string;
  readonly issuedAt: Date;
  readonly expiresAt: Date;
}

/**
 * Why a credential was refused. The reason is for tests and for a caller's own security log. It
 * is never sent to the client: every reason ends in the same response (`SESSION_EXPIRED` or
 * `UNAUTHENTICATED`), so a response cannot be used to learn why a forged credential failed.
 *
 * - `invalid`: not a credential of this type. Covers a malformed value, a bad signature (tampered
 *   or signed with another secret), a wrong or unsecured algorithm, and wrong or missing claims.
 * - `expired`: authentic, but its expiry has passed.
 * - `past_maximum_lifetime`: authentic and unexpired, but the session began longer ago than the
 *   maximum session length allows now (for example after the limit was lowered).
 */
export type CredentialRefusalReason = 'invalid' | 'expired' | 'past_maximum_lifetime';

export type CredentialVerification<Claims> =
  | { readonly isValid: true; readonly claims: Claims }
  | { readonly isValid: false; readonly reason: CredentialRefusalReason };

export interface IssueAccessOptions {
  readonly adminId: string;
  readonly now: Date;
}

export interface IssueRenewalOptions extends IssueAccessOptions {
  /** When the session began. Sign-in passes its own "now"; every renewal passes the stored value. */
  readonly sessionStartedAt: Date;
}

/** The claim names inside a credential. `sub`, `iat`, and `exp` are the registered names of RFC 7519. */
const CLAIM = { adminId: 'sub', issuedAt: 'iat', expiresAt: 'exp', sessionStart: 'sst' } as const;

const ACCESS_CLAIM_NAMES: readonly string[] = [CLAIM.adminId, CLAIM.issuedAt, CLAIM.expiresAt];
const RENEWAL_CLAIM_NAMES: readonly string[] = [...ACCESS_CLAIM_NAMES, CLAIM.sessionStart];

const encoder = new TextEncoder();

const toSeconds = (moment: Date): number => Math.floor(moment.getTime() / 1000);
const fromSeconds = (seconds: number): Date => new Date(seconds * 1000);

// ---------------------------------------------------------------------------------------------
// Expiry rules (TD-016). The one place where lifetimes are turned into moments.
// ---------------------------------------------------------------------------------------------

/** The access credential ends `accessTokenTtlSeconds` after it was issued. */
export function computeAccessExpiry(
  issuedAt: Date,
  settings: Pick<SessionCredentialSettings, 'accessTokenTtlSeconds'>,
): Date {
  return fromSeconds(toSeconds(issuedAt) + settings.accessTokenTtlSeconds);
}

/**
 * The renewal credential ends at the earlier of two moments: the inactivity limit after it was
 * issued, and the maximum session length after the session began (TD-016). Every renewal moves
 * the first moment forward and leaves the second where it was, so an active session is carried
 * along until the cap and not one second further.
 */
export function computeRenewalExpiry(
  issuedAt: Date,
  sessionStartedAt: Date,
  settings: Pick<SessionCredentialSettings, 'inactivityLimitSeconds' | 'maxLifetimeSeconds'>,
): Date {
  const afterInactivity = toSeconds(issuedAt) + settings.inactivityLimitSeconds;
  const atMaximum = toSeconds(sessionStartedAt) + settings.maxLifetimeSeconds;
  return fromSeconds(Math.min(afterInactivity, atMaximum));
}

// ---------------------------------------------------------------------------------------------
// Validity moment (DATABASE_DESIGN.md 6.1, TD-015).
// ---------------------------------------------------------------------------------------------

/**
 * Whether a credential was issued before the User's validity moment (`sessionsValidFrom`), which
 * makes it unusable.
 *
 * **Boundary decision (M5.1): a credential issued in the same second as the validity moment is
 * valid.** A credential stores its issue time in whole seconds, while the validity moment is a
 * date with milliseconds. Comparing them as they are would refuse a credential that was issued
 * after the moment but in the same second, because its issue time is cut down to the second.
 * Password change (M5.4) moves the moment and then issues fresh credentials to the Admin's own
 * session, often within the same second, and those must work. So both sides are compared in
 * whole seconds, and equal means valid: refused only when `issuedAt < validFrom`.
 *
 * The cost is a window of under one second: a credential issued earlier in the same second as
 * the moment is not refused. Sign-out and password reset move the moment to "now", so such a
 * credential would have had to be issued in the second of the change itself.
 *
 * The comparison uses the issue time and not the session start. A password change issues new
 * credentials to the Admin's own session at the moment itself, and those must pass. They begin a
 * session of their own (M5.4): the old session start is in the renewal credential, which the
 * password address never receives.
 */
export function isIssuedBeforeValidityMoment(issuedAt: Date, sessionsValidFrom: Date): boolean {
  return toSeconds(issuedAt) < toSeconds(sessionsValidFrom);
}

// ---------------------------------------------------------------------------------------------
// Issuing
// ---------------------------------------------------------------------------------------------

async function sign(
  secret: string,
  claims: Readonly<Record<string, number>>,
  adminId: string,
  issuedAt: Date,
  expiresAt: Date,
): Promise<IssuedCredential> {
  const value = await new SignJWT({ ...claims })
    .setProtectedHeader({ alg: SESSION_ALGORITHM })
    .setSubject(adminId)
    .setIssuedAt(toSeconds(issuedAt))
    .setExpirationTime(toSeconds(expiresAt))
    .sign(encoder.encode(secret));

  return { value, issuedAt, expiresAt };
}

/** Signs an access credential that ends `accessTokenTtlSeconds` from `now`. */
export function issueAccessCredential(
  { adminId, now }: IssueAccessOptions,
  settings: SessionCredentialSettings,
): Promise<IssuedCredential> {
  const issuedAt = fromSeconds(toSeconds(now));
  const expiresAt = computeAccessExpiry(issuedAt, settings);
  return sign(settings.accessTokenSecret, {}, adminId, issuedAt, expiresAt);
}

/**
 * Signs a renewal credential. Sign-in passes `now` as the session start. Every renewal passes the
 * session start it read from the old credential, so the session start never moves.
 *
 * @throws RangeError when the session is already past its maximum length. A renewal checks that
 * first (and answers `SESSION_EXPIRED`), so reaching this is a defect, and signing a credential
 * that is already expired would hide it.
 */
export async function issueRenewalCredential(
  { adminId, now, sessionStartedAt }: IssueRenewalOptions,
  settings: SessionCredentialSettings,
): Promise<IssuedCredential> {
  const issuedAt = fromSeconds(toSeconds(now));
  const startedAt = fromSeconds(toSeconds(sessionStartedAt));
  const expiresAt = computeRenewalExpiry(issuedAt, startedAt, settings);

  if (startedAt.getTime() > issuedAt.getTime() || expiresAt.getTime() <= issuedAt.getTime()) {
    throw new RangeError('A renewal credential cannot be issued for this session.');
  }

  return sign(
    settings.refreshTokenSecret,
    { [CLAIM.sessionStart]: toSeconds(startedAt) },
    adminId,
    issuedAt,
    expiresAt,
  );
}

// ---------------------------------------------------------------------------------------------
// Verifying
// ---------------------------------------------------------------------------------------------

type ClaimsOf = { readonly payload: JWTPayload };

const isWholeSeconds = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/**
 * Checks the signature, the algorithm, and the expiry with the library, then the shape of the
 * claims. The algorithm list is fixed and no clock tolerance is allowed, so a credential whose
 * expiry second has arrived is expired.
 */
async function openCredential(
  value: string,
  secret: string,
  allowedClaims: readonly string[],
  now: Date,
): Promise<ClaimsOf | CredentialRefusalReason> {
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(value, encoder.encode(secret), {
      algorithms: [SESSION_ALGORITHM],
      currentDate: now,
      clockTolerance: 0,
      requiredClaims: [...ACCESS_CLAIM_NAMES],
    }));
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    return code === 'ERR_JWT_EXPIRED' ? 'expired' : 'invalid';
  }

  const hasOnlyAllowedClaims = Object.keys(payload).every((name) => allowedClaims.includes(name));
  const hasEveryClaim = allowedClaims.every((name) => name in payload);
  if (!hasOnlyAllowedClaims || !hasEveryClaim) return 'invalid';

  const { sub, iat, exp } = payload;
  if (typeof sub !== 'string' || sub === '' || !isWholeSeconds(iat) || !isWholeSeconds(exp)) {
    return 'invalid';
  }
  if (exp <= iat) return 'invalid';

  return { payload };
}

/** Verifies an access credential: signature, algorithm, claims, and expiry. */
export async function verifyAccessCredential(
  value: string,
  settings: SessionCredentialSettings,
  now: Date,
): Promise<CredentialVerification<AccessClaims>> {
  const opened = await openCredential(value, settings.accessTokenSecret, ACCESS_CLAIM_NAMES, now);
  if (typeof opened === 'string') return { isValid: false, reason: opened };

  const issuedAt = fromSeconds(opened.payload.iat as number);
  const claimedExpiry = fromSeconds(opened.payload.exp as number);

  // The lifetime may have been lowered since this credential was issued. The shorter one wins.
  const expiresAt = new Date(
    Math.min(claimedExpiry.getTime(), computeAccessExpiry(issuedAt, settings).getTime()),
  );
  if (expiresAt.getTime() <= toSeconds(now) * 1000) return { isValid: false, reason: 'expired' };

  return { isValid: true, claims: { adminId: opened.payload.sub as string, issuedAt, expiresAt } };
}

/**
 * Verifies a renewal credential: signature, algorithm, claims, expiry, and the session's maximum
 * length. The expiry is worked out again from the claims and the current settings, and the
 * earlier of that and the stored expiry counts. A limit lowered after the credential was issued
 * therefore applies to it at once.
 *
 * Neither verification checks the validity moment, because that needs the User. The caller reads
 * the User and calls `isIssuedBeforeValidityMoment` with the claims' `issuedAt`.
 */
export async function verifyRenewalCredential(
  value: string,
  settings: SessionCredentialSettings,
  now: Date,
): Promise<CredentialVerification<RenewalClaims>> {
  const opened = await openCredential(value, settings.refreshTokenSecret, RENEWAL_CLAIM_NAMES, now);
  if (typeof opened === 'string') return { isValid: false, reason: opened };

  const { payload } = opened;
  const startedSeconds = payload[CLAIM.sessionStart];
  if (!isWholeSeconds(startedSeconds) || startedSeconds > (payload.iat as number)) {
    return { isValid: false, reason: 'invalid' };
  }

  const issuedAt = fromSeconds(payload.iat as number);
  const sessionStartedAt = fromSeconds(startedSeconds);
  const claimedExpiry = fromSeconds(payload.exp as number);
  const nowSeconds = toSeconds(now);

  const maximumEnd = toSeconds(sessionStartedAt) + settings.maxLifetimeSeconds;
  if (maximumEnd <= nowSeconds) return { isValid: false, reason: 'past_maximum_lifetime' };

  const recomputed = computeRenewalExpiry(issuedAt, sessionStartedAt, settings);
  const expiresAt = new Date(Math.min(claimedExpiry.getTime(), recomputed.getTime()));
  if (expiresAt.getTime() <= nowSeconds * 1000) return { isValid: false, reason: 'expired' };

  return {
    isValid: true,
    claims: { adminId: payload.sub as string, issuedAt, expiresAt, sessionStartedAt },
  };
}
