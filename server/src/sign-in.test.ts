import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { RateLimitsConfig } from '#config/configuration';
import { createSessionGuard } from '#middleware/session-guard';
import { registerAuthRoutes } from '#modules/auth/auth.routes';
import { createAuthService } from '#modules/auth/auth.service';
import { SYSTEM_USER_ID, UserModel } from '#modules/users/users.model';
import { userRepository } from '#modules/users/users.repository';
import {
  createUserService,
  SIGN_IN_ATTEMPT_LIMITS,
  type SignInAttemptLimits,
} from '#modules/users/users.service';
import { createAuditLog } from '#utils/audit-log';
import { hashPassword, passwordNeedsRehash, verifyPassword } from '#utils/password-protection';
import {
  verifyAccessCredential,
  verifyRenewalCredential,
  type SessionCredentialSettings,
} from '#utils/session-credentials';
import { createApp } from './app.js';
import { AUTH_GROUP_PATH } from './route-groups.js';
import { useTestDatabase } from '../test/database-harness.js';
import { createMemoryLogger } from '../test/memory-logger.js';
import { createTestPipelineConfig } from '../test/pipeline-config.js';

/**
 * AUTH-01, sign-in and attempt limiting (M5.2), through the real application: the real pipeline,
 * the real route, the real service, the real Argon2id module, and a real database engine. Only the
 * clock is replaceable, so the block's expiry can be reached without waiting fifteen minutes.
 */
useTestDatabase();

const LOGIN_PATH = `${AUTH_GROUP_PATH}/login`;

// Distinctive values, so that finding one anywhere in a log is a certain leak.
const EMAIL = 'owner@portfolio.test';
const PASSWORD = 'Canary-Passw0rd-XYZ-98765';
const WRONG_PASSWORD = 'Wrong-Canary-Passw0rd-13579';
const UNKNOWN_EMAIL = 'nobody@portfolio.test';

const SESSION: SessionCredentialSettings = {
  accessTokenSecret: 'test-access-secret-0123456789abcdef',
  refreshTokenSecret: 'test-refresh-secret-fedcba9876543210',
  accessTokenTtlSeconds: 15 * 60,
  inactivityLimitSeconds: 2 * 60 * 60,
  maxLifetimeSeconds: 24 * 60 * 60,
};

const REQUEST_ID = expect.stringMatching(/^req_[0-9a-f]+$/);

let passwordHash = '';
beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
});

/** A clock that only moves when a test moves it. */
function createClock(start = new Date()) {
  const clock = {
    current: start,
    now: () => clock.current,
    advanceSeconds: (seconds: number) => {
      clock.current = new Date(clock.current.getTime() + seconds * 1000);
    },
  };
  return clock;
}

interface AppOptions {
  signInLimit?: { max: number; windowSeconds: number };
  limits?: SignInAttemptLimits;
  clock?: ReturnType<typeof createClock>;
}

function createSignInApp({ signInLimit, limits, clock = createClock() }: AppOptions = {}) {
  const memory = createMemoryLogger();
  const userService = createUserService({
    auditLog: createAuditLog(memory.logger),
    signInLimits: limits ?? SIGN_IN_ATTEMPT_LIMITS,
    now: clock.now,
  });
  const authService = createAuthService({ userService, session: SESSION, now: clock.now });

  const generous = { max: 1000, windowSeconds: 60 };
  const rateLimits: RateLimitsConfig = {
    ...createTestPipelineConfig().rateLimits,
    signIn: signInLimit ?? generous,
  };
  const app = createApp({
    logger: memory.logger,
    trustProxyHops: 0,
    pipeline: createTestPipelineConfig({ rateLimits }),
    sessionGuard: createSessionGuard({ authService, logger: memory.logger }),
    registerRoutes: (groups, protections) =>
      registerAuthRoutes(groups, protections, { authService, logger: memory.logger }),
  });
  return { app, clock, ...memory };
}

type App = ReturnType<typeof createSignInApp>['app'];

const signIn = (app: App, body: unknown) =>
  request(app).post(LOGIN_PATH).set('Content-Type', 'application/json').send(JSON.stringify(body));

const seedUser = (overrides: { passwordHash?: string; email?: string } = {}) =>
  userRepository.create({ email: EMAIL, passwordHash, ...overrides });

const storedUser = async () => {
  const stored = await UserModel.collection.findOne({});
  if (stored === null) throw new Error('No User is stored');
  return stored;
};

/**
 * Puts the account into a state that real attempts would reach only through many slow Argon2id
 * checks. The counting itself is tested end to end once, by the test that makes five real failures.
 */
const setAttemptState = (state: { failedSignInCount: number; lockedUntil?: Date }) =>
  UserModel.collection.updateOne(
    {},
    {
      $set: {
        failedSignInCount: state.failedSignInCount,
        ...(state.lockedUntil === undefined ? {} : { lockedUntil: state.lockedUntil }),
      },
    },
  );

/** The state after the fifth failure: the count at the limit and a block that ends in 15 minutes. */
const seedBlock = (clock: ReturnType<typeof createClock>) =>
  setAttemptState({
    failedSignInCount: SIGN_IN_ATTEMPT_LIMITS.maxConsecutiveFailures,
    lockedUntil: new Date(clock.now().getTime() + SIGN_IN_ATTEMPT_LIMITS.blockSeconds * 1000),
  });

const withoutRequestId = (body: { error: Record<string, unknown> }) => ({
  error: { ...body.error, requestId: undefined },
});

const cookiesOf = (response: request.Response): string[] => {
  const header = response.headers['set-cookie'] as unknown;
  return Array.isArray(header) ? (header as string[]) : [];
};

const cookieNamed = (response: request.Response, name: string): string => {
  const found = cookiesOf(response).find((cookie) => cookie.startsWith(`${name}=`));
  if (found === undefined) throw new Error(`No ${name} cookie was set`);
  return found;
};

const valueOf = (cookie: string): string => cookie.split(';')[0]?.split('=')[1] ?? '';
const attributesOf = (cookie: string): string[] =>
  cookie
    .split(';')
    .slice(1)
    .map((part) => part.trim());

async function timeOf(run: () => Promise<unknown>): Promise<number> {
  const started = performance.now();
  await run();
  return performance.now() - started;
}

describe('AUTH-01: a successful sign-in', () => {
  it('answers 200 with the user’s id and email, and nothing else', async () => {
    await seedUser();
    const { app } = createSignInApp();

    const response = await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);

    expect(response.body).toEqual({
      data: { user: { id: SYSTEM_USER_ID.toHexString(), email: EMAIL } },
    });
    expect(Object.keys(response.body)).toEqual(['data']);
    expect(Object.keys(response.body.data.user)).toEqual(['id', 'email']);
  });

  it('puts no credential, hash, role, or counter into the body', async () => {
    await seedUser();
    const { app } = createSignInApp();

    const response = await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);

    const text = JSON.stringify(response.body);
    for (const forbidden of [
      PASSWORD,
      '$argon2',
      'passwordHash',
      'failedSignInCount',
      'lockedUntil',
    ]) {
      expect(text).not.toContain(forbidden);
    }
    expect(text).not.toContain(valueOf(cookieNamed(response, 'access_credential')));
    expect(text).not.toContain(valueOf(cookieNamed(response, 'renewal_credential')));
    expect(text).not.toMatch(/token|credential|session|role/i);
  });

  it('sets the access cookie and the renewal cookie, and only those', async () => {
    await seedUser();
    const { app } = createSignInApp();

    const response = await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);

    expect(
      cookiesOf(response)
        .map((cookie) => cookie.split('=')[0])
        .sort(),
    ).toEqual(['access_credential', 'renewal_credential']);
  });

  it('gives the cookies the attributes of TD-016: HttpOnly, Secure, SameSite=Strict, no Domain', async () => {
    await seedUser();
    const { app } = createSignInApp();

    const response = await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);

    for (const name of ['access_credential', 'renewal_credential']) {
      const attributes = attributesOf(cookieNamed(response, name));
      expect(attributes).toContain('HttpOnly');
      expect(attributes).toContain('Secure');
      expect(attributes).toContain('SameSite=Strict');
      expect(attributes.some((attribute) => /^Domain=/i.test(attribute))).toBe(false);
    }
  });

  it('sends the renewal cookie to the renewal address only, and the access cookie to the API', async () => {
    await seedUser();
    const { app } = createSignInApp();

    const response = await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);

    expect(attributesOf(cookieNamed(response, 'access_credential'))).toContain('Path=/api/v1');
    expect(attributesOf(cookieNamed(response, 'renewal_credential'))).toContain(
      'Path=/api/v1/auth/refresh',
    );
  });

  it('gives each cookie the remaining life of its own credential', async () => {
    await seedUser();
    const { app } = createSignInApp();

    const response = await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);

    const maxAgeOf = (name: string) => {
      const attribute = attributesOf(cookieNamed(response, name)).find((part) =>
        part.startsWith('Max-Age='),
      );
      return Number(attribute?.slice('Max-Age='.length));
    };
    // The credential's issue time is cut to the second, so its life is up to a second short.
    expect(maxAgeOf('access_credential')).toBeGreaterThanOrEqual(SESSION.accessTokenTtlSeconds - 1);
    expect(maxAgeOf('access_credential')).toBeLessThanOrEqual(SESSION.accessTokenTtlSeconds);
    expect(maxAgeOf('renewal_credential')).toBeGreaterThanOrEqual(
      SESSION.inactivityLimitSeconds - 1,
    );
    expect(maxAgeOf('renewal_credential')).toBeLessThanOrEqual(SESSION.inactivityLimitSeconds);
  });

  it('issues credentials that the M5.1 module verifies, for the Admin, from the same moment', async () => {
    await seedUser();
    const clock = createClock();
    const { app } = createSignInApp({ clock });

    const response = await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);

    const access = await verifyAccessCredential(
      valueOf(cookieNamed(response, 'access_credential')),
      SESSION,
      clock.now(),
    );
    const renewal = await verifyRenewalCredential(
      valueOf(cookieNamed(response, 'renewal_credential')),
      SESSION,
      clock.now(),
    );
    expect(access.isValid && access.claims.adminId).toBe(SYSTEM_USER_ID.toHexString());
    expect(renewal.isValid && renewal.claims.adminId).toBe(SYSTEM_USER_ID.toHexString());
    // A new session: its start is the moment of sign-in, which is also the renewal credential's issue time.
    expect(renewal.isValid && renewal.claims.sessionStartedAt).toEqual(
      renewal.isValid && renewal.claims.issuedAt,
    );
  });

  it('issues a different access credential and renewal credential, each unusable as the other', async () => {
    await seedUser();
    const clock = createClock();
    const { app } = createSignInApp({ clock });

    const response = await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);

    const accessValue = valueOf(cookieNamed(response, 'access_credential'));
    const renewalValue = valueOf(cookieNamed(response, 'renewal_credential'));
    expect(accessValue).not.toBe(renewalValue);
    expect((await verifyRenewalCredential(accessValue, SESSION, clock.now())).isValid).toBe(false);
    expect((await verifyAccessCredential(renewalValue, SESSION, clock.now())).isValid).toBe(false);
  });

  it('tells browsers and proxies not to store the response', async () => {
    await seedUser();
    const { app } = createSignInApp();

    const response = await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);

    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('ignores letter case and surrounding spaces in the email', async () => {
    await seedUser();
    const { app } = createSignInApp();

    const response = await signIn(app, {
      email: `  ${EMAIL.toUpperCase()}  `,
      password: PASSWORD,
    }).expect(200);

    expect(response.body.data.user.email).toBe(EMAIL);
  });

  it('uses the password exactly as typed: surrounding spaces are part of it', async () => {
    await seedUser();
    const { app } = createSignInApp();

    await signIn(app, { email: EMAIL, password: ` ${PASSWORD} ` }).expect(401);
    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);
  });
});

describe('AUTH-01: a failed sign-in gives one answer', () => {
  it('answers a wrong password with 401 INVALID_CREDENTIALS, the contract’s example, and no cookie', async () => {
    await seedUser();
    const { app } = createSignInApp();

    const response = await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(401);

    expect(response.body).toEqual({
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'The email or password is incorrect.',
        requestId: REQUEST_ID,
      },
    });
    expect(Object.keys(response.body.error)).toEqual(['code', 'message', 'requestId']);
    expect(cookiesOf(response)).toEqual([]);
  });

  it('answers an unknown email in exactly the same way', async () => {
    await seedUser();
    const { app } = createSignInApp();

    const wrongPassword = await signIn(app, { email: EMAIL, password: WRONG_PASSWORD });
    const unknownEmail = await signIn(app, { email: UNKNOWN_EMAIL, password: WRONG_PASSWORD });

    expect(unknownEmail.status).toBe(wrongPassword.status);
    expect(withoutRequestId(unknownEmail.body)).toEqual(withoutRequestId(wrongPassword.body));
    expect(Object.keys(unknownEmail.body.error)).toEqual(Object.keys(wrongPassword.body.error));
    expect(cookiesOf(unknownEmail)).toEqual(cookiesOf(wrongPassword));
    // No header tells the two apart either. Only per-request values may differ.
    const perRequest = new Set(['date', 'x-request-id', 'etag']);
    const comparable = (headers: Record<string, unknown>) =>
      Object.keys(headers)
        .filter((name) => !perRequest.has(name))
        .sort();
    expect(comparable(unknownEmail.headers)).toEqual(comparable(wrongPassword.headers));
    expect(unknownEmail.headers['content-length']).toBe(wrongPassword.headers['content-length']);
  });

  it('answers an unknown email with the correct password of the real account in the same way', async () => {
    await seedUser();
    const { app } = createSignInApp();

    const response = await signIn(app, { email: UNKNOWN_EMAIL, password: PASSWORD }).expect(401);

    expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('never says which credential was wrong, or whether the account exists or is blocked', async () => {
    await seedUser();
    const { app } = createSignInApp();

    const bodies = [
      (await signIn(app, { email: EMAIL, password: WRONG_PASSWORD })).body,
      (await signIn(app, { email: UNKNOWN_EMAIL, password: WRONG_PASSWORD })).body,
    ];

    for (const body of bodies) {
      expect(JSON.stringify(body)).not.toMatch(
        /not found|no such|unknown|exist|wrong password|disabled|locked|blocked|attempt/i,
      );
    }
  });

  it('is the same generic answer for credentials that are odd but well-formed', async () => {
    await seedUser();
    const { app } = createSignInApp();
    const odd = [
      { email: EMAIL, password: 'x'.repeat(100_000) },
      { email: EMAIL, password: '\u0000' },
      { email: EMAIL, password: '🔒'.repeat(20) },
      { email: "o'wner@portfolio.test", password: PASSWORD },
      { email: `${'a'.repeat(60)}@portfolio.test`, password: PASSWORD },
    ];

    for (const body of odd) {
      const response = await signIn(app, body);
      // The size limit of the shared pipeline may refuse the longest one. Nothing is ever a 500.
      expect([401, 413]).toContain(response.status);
      if (response.status === 401) expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
    }
  });

  it('is the same generic answer when the stored value is not an Argon2id hash, and it is counted', async () => {
    await seedUser({ passwordHash: '$sentinel$not-an-argon2id-hash' });
    const { app } = createSignInApp();

    const response = await signIn(app, { email: EMAIL, password: PASSWORD }).expect(401);

    expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
    expect((await storedUser()).failedSignInCount).toBe(1);
  });

  it('spends as long on an unknown email as on a wrong password', async () => {
    await seedUser();
    const { app } = createSignInApp({
      limits: { maxConsecutiveFailures: 1000, blockSeconds: SIGN_IN_ATTEMPT_LIMITS.blockSeconds },
    });
    const attempt = (email: string) => () =>
      signIn(app, { email, password: WRONG_PASSWORD }).then((response) => response.status);
    // The first unknown email makes the stand-in hash, which is not what is measured.
    await attempt(UNKNOWN_EMAIL)();

    const wrong: number[] = [];
    const unknown: number[] = [];
    for (let round = 0; round < 2; round += 1) {
      wrong.push(await timeOf(attempt(EMAIL)));
      unknown.push(await timeOf(attempt(UNKNOWN_EMAIL)));
    }

    // Without the stand-in verification an unknown email answers in a few milliseconds, about a
    // hundred times faster than the Argon2id check. The fastest of each is compared, because a busy
    // machine only ever makes a run slower, and the margin is wide, so only a missing check fails.
    expect(Math.min(...unknown)).toBeGreaterThan(Math.min(...wrong) * 0.5);
  });
});

describe('AUTH-01: request validation', () => {
  it.each([
    ['no body', undefined],
    ['an empty object', {}],
    ['no email', { password: PASSWORD }],
    ['no password', { email: EMAIL }],
    ['an empty password', { email: EMAIL, password: '' }],
    ['an empty email', { email: '', password: PASSWORD }],
    ['an email that is not an email', { email: 'not-an-email', password: PASSWORD }],
    ['an unknown field', { email: EMAIL, password: PASSWORD, remember: true }],
    ['a field the server controls', { email: EMAIL, password: PASSWORD, id: 'x' }],
    ['a number as the email', { email: 5, password: PASSWORD }],
    ['an object as the email (a query operator)', { email: { $ne: null }, password: PASSWORD }],
    ['an object as the password (a query operator)', { email: EMAIL, password: { $gt: '' } }],
    ['an array as the password', { email: EMAIL, password: [PASSWORD] }],
    ['null values', { email: null, password: null }],
  ])('answers %s with 422 VALIDATION_FAILED', async (_name, body) => {
    await seedUser();
    const { app } = createSignInApp();

    const response = await signIn(app, body).expect(422);

    expect(response.body.error.code).toBe('VALIDATION_FAILED');
    expect(cookiesOf(response)).toEqual([]);
  });

  it('names each field that is wrong, with a detail code, and never repeats a value', async () => {
    const { app, output } = createSignInApp();

    const response = await signIn(app, { email: 'not-an-email', password: '' }).expect(422);

    expect(response.body.error.details).toEqual([
      { field: 'email', code: 'INVALID_FORMAT', message: expect.any(String) },
      { field: 'password', code: 'REQUIRED', message: expect.any(String) },
    ]);
    expect(JSON.stringify(response.body)).not.toContain('not-an-email');
    expect(output()).not.toContain('not-an-email');
  });

  it('does not count a request that failed validation against the account', async () => {
    await seedUser();
    const { app } = createSignInApp();

    await signIn(app, { email: EMAIL, password: '' }).expect(422);
    await signIn(app, { email: EMAIL }).expect(422);

    expect((await storedUser()).failedSignInCount).toBe(0);
  });

  it('refuses a body that is not JSON with 415, and a body that is broken with 400', async () => {
    const { app } = createSignInApp();

    const form = await request(app)
      .post(LOGIN_PATH)
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send(`email=${EMAIL}&password=${PASSWORD}`)
      .expect(415);
    const broken = await request(app)
      .post(LOGIN_PATH)
      .set('Content-Type', 'application/json')
      .send('{"email": ')
      .expect(400);

    expect(form.body.error.code).toBe('UNSUPPORTED_CONTENT_TYPE');
    expect(broken.body.error.code).toBe('MALFORMED_REQUEST');
  });

  it('answers a method other than POST with 405, and never reads credentials from a query', async () => {
    await seedUser();
    const { app } = createSignInApp();

    const response = await request(app)
      .get(`${LOGIN_PATH}?email=${EMAIL}&password=${PASSWORD}`)
      .expect(405);

    expect(response.body.error.code).toBe('METHOD_NOT_ALLOWED');
    expect(cookiesOf(response)).toEqual([]);
  });
});

describe('AUTH-01: counting failed attempts and the block (TD-027)', () => {
  it('adds one to the count, and records when, for every wrong password', async () => {
    await seedUser();
    const clock = createClock();
    const { app } = createSignInApp({ clock });

    await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(401);
    await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(401);

    const stored = await storedUser();
    expect(stored.failedSignInCount).toBe(2);
    expect(stored.lastFailedSignInAt).toEqual(clock.now());
    expect(stored.lockedUntil).toBeUndefined();
  });

  it('does not block before the fifth failure', async () => {
    await seedUser();
    await setAttemptState({ failedSignInCount: 3 });
    const { app } = createSignInApp();

    await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(401);

    const stored = await storedUser();
    expect(stored.failedSignInCount).toBe(4);
    expect(stored.lockedUntil).toBeUndefined();
    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);
  });

  it('sets the 15-minute block on the fifth failure, which still answers INVALID_CREDENTIALS', async () => {
    await seedUser();
    const clock = createClock();
    const { app } = createSignInApp({ clock });

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(401);
    }
    const fifth = await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(401);

    expect(fifth.body.error.code).toBe('INVALID_CREDENTIALS');
    const stored = await storedUser();
    expect(stored.failedSignInCount).toBe(5);
    expect(stored.lockedUntil).toEqual(new Date(clock.now().getTime() + 15 * 60 * 1000));
  });

  it('answers the sixth attempt with 429 SIGN_IN_TEMPORARILY_BLOCKED and the retry time, as in the contract', async () => {
    await seedUser();
    const { app, clock } = createSignInApp();
    await seedBlock(clock);

    const sixth = await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(429);

    expect(sixth.body).toEqual({
      error: {
        code: 'SIGN_IN_TEMPORARILY_BLOCKED',
        message: 'Too many failed attempts. Please try again later.',
        retryAfterSeconds: 900,
        requestId: REQUEST_ID,
      },
    });
    expect(Object.keys(sixth.body.error)).toEqual([
      'code',
      'message',
      'retryAfterSeconds',
      'requestId',
    ]);
    expect(sixth.headers['retry-after']).toBe('900');
    expect(cookiesOf(sixth)).toEqual([]);
  });

  it('states the time that is left, not the full block, as the block runs down', async () => {
    await seedUser();
    const clock = createClock();
    const { app } = createSignInApp({ clock });
    await seedBlock(clock);

    clock.advanceSeconds(10 * 60);
    const response = await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(429);

    expect(response.body.error.retryAfterSeconds).toBe(300);
    expect(response.headers['retry-after']).toBe('300');
  });

  it('refuses the correct password while the block lasts, without counting the attempt', async () => {
    await seedUser();
    const { app, clock } = createSignInApp();
    await seedBlock(clock);

    const response = await signIn(app, { email: EMAIL, password: PASSWORD }).expect(429);

    expect(response.body.error.code).toBe('SIGN_IN_TEMPORARILY_BLOCKED');
    expect(cookiesOf(response)).toEqual([]);
    const stored = await storedUser();
    expect(stored.failedSignInCount).toBe(5);
  });

  it('does not lengthen the block when attempts keep coming', async () => {
    await seedUser();
    const clock = createClock();
    const { app } = createSignInApp({ clock });
    await seedBlock(clock);
    const lockedUntil = (await storedUser()).lockedUntil;

    clock.advanceSeconds(60);
    await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(429);
    await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(429);

    expect((await storedUser()).lockedUntil).toEqual(lockedUntil);
  });

  it('keeps refusing up to the last second of the block, and accepts the correct password after it', async () => {
    await seedUser();
    const clock = createClock();
    const { app } = createSignInApp({ clock });
    await seedBlock(clock);

    clock.advanceSeconds(15 * 60 - 1);
    const lastSecond = await signIn(app, { email: EMAIL, password: PASSWORD }).expect(429);
    expect(lastSecond.body.error.retryAfterSeconds).toBe(1);

    clock.advanceSeconds(1);
    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);
  });

  it('resets the count and removes the block when the sign-in after the block succeeds', async () => {
    await seedUser();
    const clock = createClock();
    const { app } = createSignInApp({ clock });
    await seedBlock(clock);
    clock.advanceSeconds(15 * 60 + 1);

    const response = await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);

    const stored = await storedUser();
    expect(stored.failedSignInCount).toBe(0);
    expect(stored.lockedUntil).toBeUndefined();
    expect(cookiesOf(response)).toHaveLength(2);
  });

  it('blocks again at once when a wrong password follows the end of a block', async () => {
    await seedUser();
    const clock = createClock();
    const { app } = createSignInApp({ clock });
    await seedBlock(clock);
    clock.advanceSeconds(15 * 60 + 1);

    await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(401);

    const stored = await storedUser();
    expect(stored.failedSignInCount).toBe(6);
    expect(stored.lockedUntil).toEqual(new Date(clock.now().getTime() + 15 * 60 * 1000));
    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(429);
  });

  it('resets the count after failures that did not reach the block, when the password is right', async () => {
    await seedUser();
    await setAttemptState({ failedSignInCount: 3 });
    const { app } = createSignInApp();

    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);

    expect((await storedUser()).failedSignInCount).toBe(0);
  });

  it('counts simultaneous wrong attempts without losing any, and blocks', async () => {
    await seedUser();
    const { app } = createSignInApp();

    const responses = await Promise.all(
      Array.from({ length: 6 }, () => signIn(app, { email: EMAIL, password: WRONG_PASSWORD })),
    );

    const counted = responses.filter((response) => response.status === 401).length;
    expect(responses.every((response) => [401, 429].includes(response.status))).toBe(true);
    const stored = await storedUser();
    expect(stored.failedSignInCount).toBe(counted);
    expect(counted).toBeGreaterThanOrEqual(5);
    expect(stored.lockedUntil).toBeInstanceOf(Date);
    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(429);
  });

  it('never blocks an unknown email, and never counts it against the real account', async () => {
    await seedUser();
    const { app } = createSignInApp();

    for (let attempt = 1; attempt <= 6; attempt += 1) {
      const response = await signIn(app, { email: UNKNOWN_EMAIL, password: WRONG_PASSWORD });
      expect(response.status).toBe(401);
    }

    const stored = await storedUser();
    expect(stored.failedSignInCount).toBe(0);
    expect(stored.lockedUntil).toBeUndefined();
    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);
  });
});

describe('AUTH-01: the strict client rate limit (TD-027)', () => {
  // The limiter counts a request when it arrives, before any password is checked. These tests use
  // windows that are long compared with a request, or send their burst all at once, so how long an
  // Argon2id check takes on the machine cannot change how many requests fall inside one window.
  const LONG_WINDOW = 60;

  it('lets attempts through up to the limit', async () => {
    await seedUser();
    const { app } = createSignInApp({ signInLimit: { max: 2, windowSeconds: LONG_WINDOW } });

    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);
    await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(401);
  });

  it('answers 429 TOO_MANY_REQUESTS with Retry-After once the limit is reached', async () => {
    await seedUser();
    const { app } = createSignInApp({ signInLimit: { max: 2, windowSeconds: LONG_WINDOW } });
    await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(401);
    await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(401);

    const response = await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(429);

    expect(response.body).toEqual({
      error: {
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many requests. Please wait a moment and try again.',
        requestId: REQUEST_ID,
      },
    });
    const retryAfter = Number(response.headers['retry-after']);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(LONG_WINDOW);
    expect(cookiesOf(response)).toEqual([]);
  });

  it('protects the endpoint against unknown emails, which no User counter can', async () => {
    await seedUser();
    const { app } = createSignInApp({ signInLimit: { max: 2, windowSeconds: LONG_WINDOW } });
    await signIn(app, { email: 'guess1@portfolio.test', password: WRONG_PASSWORD }).expect(401);
    await signIn(app, { email: 'guess2@portfolio.test', password: WRONG_PASSWORD }).expect(401);

    const response = await signIn(app, {
      email: 'guess3@portfolio.test',
      password: WRONG_PASSWORD,
    });

    expect(response.status).toBe(429);
    expect(response.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect((await storedUser()).failedSignInCount).toBe(0);
  });

  it('refuses before any password is checked, so a limited client is not counted against the account', async () => {
    await seedUser();
    const { app } = createSignInApp({ signInLimit: { max: 1, windowSeconds: LONG_WINDOW } });
    await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(401);

    await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(429);

    expect((await storedUser()).failedSignInCount).toBe(1);
  });

  it('counts successful sign-ins, and requests that fail validation, like any other attempt', async () => {
    await seedUser();
    const { app } = createSignInApp({ signInLimit: { max: 3, windowSeconds: LONG_WINDOW } });

    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);
    await signIn(app, { email: EMAIL }).expect(422);
    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);

    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(429);
  });

  it('is independent of the account block: each answers when its own limit is reached', async () => {
    await seedUser();
    const { app, clock } = createSignInApp({
      signInLimit: { max: 2, windowSeconds: LONG_WINDOW },
    });
    await seedBlock(clock);

    const first = await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(429);
    const second = await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(429);
    const third = await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(429);

    expect(first.body.error.code).toBe('SIGN_IN_TEMPORARILY_BLOCKED');
    expect(second.body.error.code).toBe('SIGN_IN_TEMPORARILY_BLOCKED');
    expect(third.body.error.code).toBe('TOO_MANY_REQUESTS');
  });

  it('allows attempts again after the window', async () => {
    await seedUser();
    const windowSeconds = 1;
    const { app } = createSignInApp({ signInLimit: { max: 2, windowSeconds } });

    // Requests that fail validation are counted like any other and cost no password check, so the
    // whole burst arrives inside one window however slow the machine is.
    const burst = await Promise.all(
      Array.from({ length: 3 }, () => signIn(app, { email: UNKNOWN_EMAIL })),
    );
    expect(burst.map((response) => response.status).sort()).toEqual([422, 422, 429]);

    await new Promise((resolve) => setTimeout(resolve, windowSeconds * 1000 + 200));

    await signIn(app, { email: UNKNOWN_EMAIL, password: WRONG_PASSWORD }).expect(401);
  });

  it('logs the limit as one security warning for the sign-in group, with no address and no email', async () => {
    await seedUser();
    const { app, entries, output } = createSignInApp({
      signInLimit: { max: 1, windowSeconds: LONG_WINDOW },
    });
    await signIn(app, { email: UNKNOWN_EMAIL, password: WRONG_PASSWORD }).expect(401);
    await signIn(app, { email: UNKNOWN_EMAIL, password: WRONG_PASSWORD }).expect(429);

    const limited = entries.filter((entry) => entry.event === 'rate_limit_triggered');

    expect(limited).toHaveLength(1);
    expect(limited[0]).toMatchObject({ level: 'warn', category: 'security', group: 'sign_in' });
    expect(output()).not.toContain(UNKNOWN_EMAIL);
    expect(output()).not.toMatch(/127\.0\.0\.1|::1|::ffff/);
  });
});

describe('AUTH-01: security log entries', () => {
  const securityEvents = (entries: { event: string }[]) =>
    entries.filter((entry) => entry.event.startsWith('sign_in_')).map((entry) => entry.event);

  it('writes one sign_in_succeeded entry for a success, at info level', async () => {
    await seedUser();
    const { app, entries } = createSignInApp();

    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);

    expect(securityEvents(entries)).toEqual(['sign_in_succeeded']);
    expect(entries.find((entry) => entry.event === 'sign_in_succeeded')).toMatchObject({
      level: 'info',
      category: 'security',
      requestId: REQUEST_ID,
    });
  });

  it('writes one sign_in_failed entry for a wrong password, at warning level', async () => {
    await seedUser();
    const { app, entries } = createSignInApp();

    await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(401);

    expect(securityEvents(entries)).toEqual(['sign_in_failed']);
    expect(entries.find((entry) => entry.event === 'sign_in_failed')).toMatchObject({
      level: 'warn',
      category: 'security',
      requestId: REQUEST_ID,
    });
  });

  it('writes the same entry for an unknown email as for a wrong password', async () => {
    await seedUser();
    const wrongPassword = createSignInApp();
    const unknownEmail = createSignInApp();

    await signIn(wrongPassword.app, { email: EMAIL, password: WRONG_PASSWORD }).expect(401);
    await signIn(unknownEmail.app, { email: UNKNOWN_EMAIL, password: WRONG_PASSWORD }).expect(401);

    const failureOf = (entries: Record<string, unknown>[]) =>
      Object.fromEntries(
        Object.entries(entries.find((entry) => entry.event === 'sign_in_failed') ?? {}).filter(
          ([name]) => name !== 'time' && name !== 'requestId',
        ),
      );
    expect(failureOf(unknownEmail.entries)).toEqual(failureOf(wrongPassword.entries));
    expect(failureOf(wrongPassword.entries)).not.toEqual({});
  });

  it('writes sign_in_blocked when the block is set, and again for each refused attempt, with the retry time', async () => {
    await seedUser();
    await setAttemptState({ failedSignInCount: 4 });
    const { app, entries } = createSignInApp();

    await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(401);
    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(429);

    expect(securityEvents(entries)).toEqual([
      'sign_in_failed',
      'sign_in_blocked',
      'sign_in_blocked',
    ]);
    const blocked = entries.filter((entry) => entry.event === 'sign_in_blocked');
    expect(blocked.map((entry) => entry.retryAfterSeconds)).toEqual([900, 900]);
    expect(blocked[0]).toMatchObject({ level: 'warn', category: 'security' });
  });

  it('writes no sign_in_succeeded entry for a refusal, and no failure entry for a success', async () => {
    await seedUser();
    const { app, entries } = createSignInApp();

    await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(401);
    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);

    expect(securityEvents(entries)).toEqual(['sign_in_failed', 'sign_in_succeeded']);
  });

  it('never writes a password, a hash, a credential, a cookie, a secret, or the email', async () => {
    await seedUser();
    const { app, output } = createSignInApp();

    const success = await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);
    await setAttemptState({ failedSignInCount: 4 });
    await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(401);
    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(429);
    await signIn(app, { email: UNKNOWN_EMAIL, password: WRONG_PASSWORD }).expect(401);
    await signIn(app, { email: EMAIL, password: '' }).expect(422);
    await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).set('Cookie', 'x=y').expect(429);

    const log = output();
    const leaks = [
      PASSWORD,
      WRONG_PASSWORD,
      passwordHash,
      '$argon2',
      valueOf(cookieNamed(success, 'access_credential')),
      valueOf(cookieNamed(success, 'renewal_credential')),
      'eyJ',
      SESSION.accessTokenSecret,
      SESSION.refreshTokenSecret,
      EMAIL,
      UNKNOWN_EMAIL,
    ];
    for (const leak of leaks) expect(log).not.toContain(leak);
    expect(log).not.toMatch(/set-cookie|authorization/i);
    expect(log.length).toBeGreaterThan(0);
  });

  it('writes no password or credential into the response of a refusal either', async () => {
    await seedUser();
    const { app } = createSignInApp();

    const responses = [
      await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }),
      await signIn(app, { email: EMAIL, password: '' }),
    ];

    for (const response of responses) {
      expect(JSON.stringify(response.body)).not.toContain(WRONG_PASSWORD);
      expect(JSON.stringify(response.headers)).not.toContain(WRONG_PASSWORD);
    }
  });
});

describe('AUTH-01: a hash made with weaker parameters (TD-026)', () => {
  it('is replaced by a current one after a correct password, and the password still works', async () => {
    const { hash } = await import('argon2');
    const weak = await hash(PASSWORD, { type: 2, memoryCost: 8192, timeCost: 2, parallelism: 1 });
    expect(passwordNeedsRehash(weak)).toBe(true);
    await seedUser({ passwordHash: weak });
    const { app } = createSignInApp();

    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);

    const stored = (await userRepository.findByEmailForAuthentication(EMAIL))?.passwordHash ?? '';
    expect(stored).not.toBe(weak);
    expect(passwordNeedsRehash(stored)).toBe(false);
    expect((await verifyPassword(stored, PASSWORD)).isValid).toBe(true);
    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);
  });

  it('is not replaced after a wrong password', async () => {
    const { hash } = await import('argon2');
    const weak = await hash(PASSWORD, { type: 2, memoryCost: 8192, timeCost: 2, parallelism: 1 });
    await seedUser({ passwordHash: weak });
    const { app } = createSignInApp();

    await signIn(app, { email: EMAIL, password: WRONG_PASSWORD }).expect(401);

    expect((await userRepository.findByEmailForAuthentication(EMAIL))?.passwordHash).toBe(weak);
  });

  it('leaves a current hash as it is', async () => {
    await seedUser();
    const { app } = createSignInApp();

    await signIn(app, { email: EMAIL, password: PASSWORD }).expect(200);

    expect((await userRepository.findByEmailForAuthentication(EMAIL))?.passwordHash).toBe(
      passwordHash,
    );
  });
});
