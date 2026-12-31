import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { RateLimitConfig, RateLimitsConfig } from '#config/configuration';
import { createSessionGuard } from '#middleware/session-guard';
import { createAuthService } from '#modules/auth/auth.service';
import { SYSTEM_USER_ID, UserModel } from '#modules/users/users.model';
import { userRepository } from '#modules/users/users.repository';
import { createUserService } from '#modules/users/users.service';
import { createAuditLog } from '#utils/audit-log';
import { hashPassword, verifyPassword } from '#utils/password-protection';
import {
  issueAccessCredential,
  issueRenewalCredential,
  verifyAccessCredential,
  verifyRenewalCredential,
  type SessionCredentialSettings,
} from '#utils/session-credentials';
import { createApp } from './app.js';
import { registerAllRoutes } from './register-routes.js';
import { ADMIN_GROUP_PATH, AUTH_GROUP_PATH, RENEWAL_PATH } from './route-groups.js';
import { useTestDatabase } from '../test/database-harness.js';
import { createMemoryLogger } from '../test/memory-logger.js';
import { unusedSettingService } from '../test/unused-setting-service.js';
import { unusedSkillService } from '../test/unused-skill-service.js';
import { createTestPipelineConfig } from '../test/pipeline-config.js';

/**
 * AUTH-03 (sign-out) and AUTH-05 (password change), M5.4, through the real application: the real
 * pipeline, the real guard, the real routes, the real services, the real Argon2id module, and a real
 * database engine. Only the clock is replaceable, so credentials reach different moments without
 * waiting. Credentials are issued by the M5.1 module where a test needs one at a chosen moment, and
 * by the real sign-in where a test follows a whole session.
 */
useTestDatabase();

const ME_PATH = `${AUTH_GROUP_PATH}/me`;
const LOGIN_PATH = `${AUTH_GROUP_PATH}/login`;
const LOGOUT_PATH = `${AUTH_GROUP_PATH}/logout`;
const PASSWORD_PATH = `${AUTH_GROUP_PATH}/password`;
const STAND_IN_PATH = `${ADMIN_GROUP_PATH}/stand-in`;
const SITE = createTestPipelineConfig().siteUrl;
const ADMIN_ID = SYSTEM_USER_ID.toHexString();

// Distinctive values, so that finding one anywhere in a log or a body is a certain leak.
const EMAIL = 'owner@portfolio.test';
const PASSWORD = 'Canary-Passw0rd-XYZ-98765';
const NEW_PASSWORD = 'Another-Canary-Passw0rd-54321';
const WRONG_PASSWORD = 'Wrong-Canary-Passw0rd-11111';

const SESSION: SessionCredentialSettings = {
  accessTokenSecret: 'test-access-secret-0123456789abcdef',
  refreshTokenSecret: 'test-refresh-secret-fedcba9876543210',
  accessTokenTtlSeconds: 15 * 60,
  inactivityLimitSeconds: 2 * 60 * 60,
  maxLifetimeSeconds: 24 * 60 * 60,
};
const OTHER_SECRETS: SessionCredentialSettings = {
  ...SESSION,
  accessTokenSecret: 'another-access-secret-0123456789abcd',
  refreshTokenSecret: 'another-refresh-secret-fedcba987654321',
};

const REQUEST_ID = expect.stringMatching(/^req_[0-9a-f]+$/);
const UNAUTHENTICATED = {
  error: { code: 'UNAUTHENTICATED', message: 'Please sign in to continue.', requestId: REQUEST_ID },
};
const SESSION_EXPIRED = {
  error: {
    code: 'SESSION_EXPIRED',
    message: 'Your session has ended. Please sign in again.',
    requestId: REQUEST_ID,
  },
};
const FORBIDDEN = {
  error: {
    code: 'FORBIDDEN',
    message: 'This request could not be completed.',
    requestId: REQUEST_ID,
  },
};
const validationFailed = (details: { field: string; code: string; message: string }[]) => ({
  error: {
    code: 'VALIDATION_FAILED',
    message: 'Please correct the highlighted fields.',
    details,
    requestId: REQUEST_ID,
  },
});
const INCORRECT = {
  field: 'currentPassword',
  code: 'INCORRECT',
  message: 'The current password is incorrect.',
};
const TOO_WEAK = {
  field: 'newPassword',
  code: 'PASSWORD_TOO_WEAK',
  message: 'The password must have at least 12 characters.',
};
const UNCHANGED = {
  field: 'newPassword',
  code: 'PASSWORD_UNCHANGED',
  message: 'The new password must be different from the current password.',
};

let passwordHash = '';
beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
});

/** A clock that only moves when a test moves it. */
function createClock(start = new Date('2026-12-03T09:00:00.000Z')) {
  const clock = {
    current: start,
    startedAt: start,
    now: () => clock.current,
    advanceSeconds: (seconds: number) => {
      clock.current = new Date(clock.current.getTime() + seconds * 1000);
    },
    advanceMilliseconds: (milliseconds: number) => {
      clock.current = new Date(clock.current.getTime() + milliseconds);
    },
  };
  return clock;
}
type Clock = ReturnType<typeof createClock>;

interface AppOptions {
  clock?: Clock;
  passwordLimit?: RateLimitConfig;
}

function createAuthApp({ clock = createClock(), passwordLimit }: AppOptions = {}) {
  const memory = createMemoryLogger();
  const userService = createUserService({
    auditLog: createAuditLog(memory.logger),
    now: clock.now,
  });
  const authService = createAuthService({ userService, session: SESSION, now: clock.now });

  const generous = { max: 1000, windowSeconds: 60 };
  const rateLimits: RateLimitsConfig = {
    ...createTestPipelineConfig().rateLimits,
    password: passwordLimit ?? generous,
  };
  const app = createApp({
    logger: memory.logger,
    trustProxyHops: 0,
    pipeline: createTestPipelineConfig({ rateLimits }),
    sessionGuard: createSessionGuard({ authService, logger: memory.logger }),
    registerRoutes: (groups, protections) => {
      registerAllRoutes(groups, protections, {
        authService,
        settingService: unusedSettingService,
        skillService: unusedSkillService,
        logger: memory.logger,
      });
      // A stand-in admin module. It exists in tests only.
      groups.adminRoutes.get('/stand-in', (_req, res) => void res.status(200).send('reached'));
    },
  });
  return { app, clock, ...memory };
}
type App = ReturnType<typeof createAuthApp>['app'];

/** The validity moment starts long before the test clock, so only a test that moves it ends sessions. */
const seedUser = () =>
  userRepository.create({
    email: EMAIL,
    passwordHash,
    sessionsValidFrom: new Date('2026-01-01T00:00:00.000Z'),
  });

const storedUser = async () => {
  const stored = await UserModel.collection.findOne({});
  if (stored === null) throw new Error('No User is stored');
  return stored as unknown as { passwordHash: string; sessionsValidFrom: Date };
};

const setValidityMoment = (moment: Date) =>
  UserModel.collection.updateOne({}, { $set: { sessionsValidFrom: moment } });

interface Credentials {
  access: string;
  renewal: string;
}

/** Both credentials of a session that began at `startedAt`, issued at `issuedAt`. */
async function issueSession(
  startedAt: Date,
  issuedAt: Date = startedAt,
  settings: SessionCredentialSettings = SESSION,
): Promise<Credentials> {
  const [access, renewal] = await Promise.all([
    issueAccessCredential({ adminId: ADMIN_ID, now: issuedAt }, settings),
    issueRenewalCredential(
      { adminId: ADMIN_ID, now: issuedAt, sessionStartedAt: startedAt },
      settings,
    ),
  ]);
  return { access: access.value, renewal: renewal.value };
}

const cookieHeader = (cookies: { access?: string; renewal?: string }): string[] => [
  ...(cookies.access === undefined ? [] : [`access_credential=${cookies.access}`]),
  ...(cookies.renewal === undefined ? [] : [`renewal_credential=${cookies.renewal}`]),
];

const asAdmin = (app: App, path: string, cookies: { access?: string }) =>
  request(app).get(path).set('Cookie', cookieHeader(cookies));

const renew = (app: App, cookies: { renewal?: string }) =>
  request(app).post(RENEWAL_PATH).set('Cookie', cookieHeader(cookies)).set('Origin', SITE);

const signOut = (
  app: App,
  cookies: { access?: string; renewal?: string } = {},
  origin: string | null = SITE,
) => {
  const pending = request(app).post(LOGOUT_PATH).set('Cookie', cookieHeader(cookies));
  return origin === null ? pending : pending.set('Origin', origin);
};

interface PasswordBody {
  currentPassword?: unknown;
  newPassword?: unknown;
  [other: string]: unknown;
}

const changePassword = (
  app: App,
  cookies: { access?: string },
  body: PasswordBody,
  origin: string | null = SITE,
) => {
  const pending = request(app).put(PASSWORD_PATH).set('Cookie', cookieHeader(cookies));
  return (origin === null ? pending : pending.set('Origin', origin)).send(body);
};

const signIn = (app: App, password: string) =>
  request(app).post(LOGIN_PATH).send({ email: EMAIL, password });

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

/** The two cookies a response set, as the credentials a browser would send back. */
const credentialsOf = (response: request.Response): Credentials => ({
  access: valueOf(cookieNamed(response, 'access_credential')),
  renewal: valueOf(cookieNamed(response, 'renewal_credential')),
});

/** Changes one character in the middle of the signature, so the signature no longer matches. */
function tamper(credential: string): string {
  const [header, payload, signature] = credential.split('.') as [string, string, string];
  const middle = Math.floor(signature.length / 2);
  const replacement = signature[middle] === 'A' ? 'B' : 'A';
  return `${header}.${payload}.${signature.slice(0, middle)}${replacement}${signature.slice(middle + 1)}`;
}

const EPOCH = 'Expires=Thu, 01 Jan 1970 00:00:00 GMT';

/** Both cookies cleared, with the path and flags they were set with (clearing needs them to match). */
function expectBothCookiesCleared(response: request.Response): void {
  const access = cookieNamed(response, 'access_credential');
  const renewal = cookieNamed(response, 'renewal_credential');
  expect(valueOf(access)).toBe('');
  expect(valueOf(renewal)).toBe('');
  expect(attributesOf(access)).toEqual(
    expect.arrayContaining(['Path=/api/v1', EPOCH, 'HttpOnly', 'Secure', 'SameSite=Strict']),
  );
  expect(attributesOf(renewal)).toEqual(
    expect.arrayContaining([
      'Path=/api/v1/auth/refresh',
      EPOCH,
      'HttpOnly',
      'Secure',
      'SameSite=Strict',
    ]),
  );
  expect(attributesOf(access).some((attribute) => attribute.startsWith('Domain'))).toBe(false);
  expect(attributesOf(renewal).some((attribute) => attribute.startsWith('Domain'))).toBe(false);
}

/** Nothing that must stay secret is in what was logged, and nothing sensitive is in what was sent. */
function expectNoLeak(output: string, credentials: Credentials[] = []): void {
  const forbidden = [
    PASSWORD,
    NEW_PASSWORD,
    WRONG_PASSWORD,
    EMAIL,
    passwordHash,
    '$argon2id',
    SESSION.accessTokenSecret,
    SESSION.refreshTokenSecret,
    'access_credential',
    'renewal_credential',
    ...credentials.flatMap(({ access, renewal }) => [access, renewal]),
  ];
  for (const value of forbidden) expect(output).not.toContain(value);
}

const eventsNamed = (entries: { event: string }[], event: string) =>
  entries.filter((entry) => entry.event === event);

// ---------------------------------------------------------------------------------------------
// AUTH-03: sign-out
// ---------------------------------------------------------------------------------------------

describe('AUTH-03 sign-out', () => {
  it('answers 204 with no body, clears both cookies exactly, and is never stored', async () => {
    await seedUser();
    const { app, clock } = createAuthApp();
    const credentials = await issueSession(clock.now());
    clock.advanceSeconds(5);

    const response = await signOut(app, credentials).expect(204);

    expect(response.text).toBe('');
    expect(response.body).toEqual({});
    expect(response.headers['content-type']).toBeUndefined();
    expect(response.headers['cache-control']).toBe('no-store');
    expect(cookiesOf(response)).toHaveLength(2);
    expectBothCookiesCleared(response);
  });

  it('moves the validity moment to the moment of the sign-out', async () => {
    await seedUser();
    const { app, clock } = createAuthApp();
    const credentials = await issueSession(clock.now());
    clock.advanceSeconds(5);

    await signOut(app, credentials).expect(204);

    expect((await storedUser()).sessionsValidFrom).toEqual(clock.now());
  });

  it('makes a copied access credential stop working at once, with SESSION_EXPIRED', async () => {
    await seedUser();
    const { app, clock } = createAuthApp();
    const credentials = await issueSession(clock.now());
    clock.advanceSeconds(1);
    await asAdmin(app, ME_PATH, credentials).expect(200);
    clock.advanceSeconds(4);

    await signOut(app, credentials).expect(204);

    const onCurrentUser = await asAdmin(app, ME_PATH, credentials).expect(401);
    expect(onCurrentUser.body).toEqual(SESSION_EXPIRED);
    const onAdminRoute = await asAdmin(app, STAND_IN_PATH, credentials).expect(401);
    expect(onAdminRoute.body).toEqual(SESSION_EXPIRED);
  });

  it('makes a copied renewal credential stop working at once, so the session cannot be revived', async () => {
    await seedUser();
    const { app, clock } = createAuthApp();
    const credentials = await issueSession(clock.now());
    clock.advanceSeconds(5);

    await signOut(app, credentials).expect(204);

    const response = await renew(app, credentials).expect(401);
    expect(response.body).toEqual(SESSION_EXPIRED);
    expect(cookiesOf(response)).toEqual([]);
  });

  it('ends every other copy of every earlier session too (one Admin, every device, A-14)', async () => {
    await seedUser();
    const { app, clock } = createAuthApp();
    const laptop = await issueSession(clock.now());
    clock.advanceSeconds(2);
    const phone = await issueSession(clock.now());
    clock.advanceSeconds(8);

    await signOut(app, laptop).expect(204);

    for (const device of [laptop, phone]) {
      expect((await asAdmin(app, ME_PATH, device).expect(401)).body).toEqual(SESSION_EXPIRED);
      expect((await renew(app, device).expect(401)).body).toEqual(SESSION_EXPIRED);
    }
  });

  it('is idempotent: a second sign-out with the same copied credentials answers the same 204 and ends nothing more', async () => {
    await seedUser();
    const { app, clock } = createAuthApp();
    const credentials = await issueSession(clock.now());
    clock.advanceSeconds(5);
    const first = await signOut(app, credentials).expect(204);
    const momentAfterFirst = (await storedUser()).sessionsValidFrom;
    clock.advanceSeconds(30);

    const second = await signOut(app, credentials).expect(204);

    expect(second.text).toBe('');
    expect(cookiesOf(second)).toEqual(cookiesOf(first));
    expectBothCookiesCleared(second);
    expect((await storedUser()).sessionsValidFrom).toEqual(momentAfterFirst);
  });

  it('does not let a second sign-out end a session that began after the first one', async () => {
    await seedUser();
    const { app, clock } = createAuthApp();
    const old = await issueSession(clock.now());
    clock.advanceSeconds(5);
    await signOut(app, old).expect(204);
    clock.advanceSeconds(5);
    const fresh = await issueSession(clock.now());
    clock.advanceSeconds(5);

    // The first session's copy is refused, so it ends nothing, and the new session lives on.
    await signOut(app, old).expect(204);

    await asAdmin(app, ME_PATH, fresh).expect(200);
  });

  it('answers 204 and clears both cookies when no session exists, and changes nothing', async () => {
    await seedUser();
    const { app } = createAuthApp();
    const before = (await storedUser()).sessionsValidFrom;

    const response = await signOut(app).expect(204);

    expect(response.text).toBe('');
    expectBothCookiesCleared(response);
    expect((await storedUser()).sessionsValidFrom).toEqual(before);
  });

  it('answers the same whether or not a session existed, so the response does not leak it', async () => {
    await seedUser();
    const { app, clock } = createAuthApp();
    const credentials = await issueSession(clock.now());
    clock.advanceSeconds(5);

    const withSession = await signOut(app, credentials).expect(204);
    const withoutSession = await signOut(app).expect(204);

    expect(withoutSession.status).toBe(withSession.status);
    expect(withoutSession.text).toBe(withSession.text);
    expect(cookiesOf(withoutSession)).toEqual(cookiesOf(withSession));
    for (const name of ['cache-control', 'content-type', 'content-length', 'vary']) {
      expect(withoutSession.headers[name]).toEqual(withSession.headers[name]);
    }
  });

  it('answers 204 before any user exists, as it does for any visitor', async () => {
    const { app } = createAuthApp();

    const response = await signOut(app).expect(204);

    expectBothCookiesCleared(response);
  });

  it('is not a way for a visitor to sign the Admin out: a request that proves no session ends nothing', async () => {
    await seedUser();
    const { app, clock } = createAuthApp();
    const admin = await issueSession(clock.now());
    clock.advanceSeconds(5);
    const before = (await storedUser()).sessionsValidFrom;
    const expired = await issueSession(new Date(clock.now().getTime() - 3600_000));
    const otherSecrets = await issueSession(clock.now(), clock.now(), OTHER_SECRETS);

    const attempts: { access?: string; renewal?: string }[] = [
      {},
      { access: 'not-a-credential' },
      { access: tamper(admin.access) },
      { access: otherSecrets.access },
      { access: expired.access },
      // A renewal credential is not an access credential, in the access cookie or on its own.
      { access: admin.renewal },
      { renewal: admin.renewal },
    ];
    for (const attempt of attempts) {
      const response = await signOut(app, attempt).expect(204);
      expectBothCookiesCleared(response);
    }

    expect((await storedUser()).sessionsValidFrom).toEqual(before);
    await asAdmin(app, ME_PATH, admin).expect(200);
    await renew(app, admin).expect(204);
  });

  it('does not end sessions for a credential of an Admin that does not exist', async () => {
    await seedUser();
    const { app, clock } = createAuthApp();
    const admin = await issueSession(clock.now());
    const stranger = await issueAccessCredential(
      { adminId: 'ffffffffffffffffffffffff', now: clock.now() },
      SESSION,
    );
    clock.advanceSeconds(5);

    await signOut(app, { access: stranger.value }).expect(204);

    await asAdmin(app, ME_PATH, admin).expect(200);
  });

  it('works for a session made by the real sign-in, and the cookies it handed out are dead afterwards', async () => {
    await seedUser();
    const { app, clock } = createAuthApp();
    const login = await signIn(app, PASSWORD).expect(200);
    const copied = credentialsOf(login);
    clock.advanceSeconds(30);
    await asAdmin(app, ME_PATH, copied).expect(200);

    await signOut(app, copied).expect(204);

    clock.advanceSeconds(1);
    expect((await asAdmin(app, ME_PATH, copied).expect(401)).body).toEqual(SESSION_EXPIRED);
    expect((await renew(app, copied).expect(401)).body).toEqual(SESSION_EXPIRED);
    // A new sign-in is a new session and works.
    const again = await signIn(app, PASSWORD).expect(200);
    await asAdmin(app, ME_PATH, credentialsOf(again)).expect(200);
  });

  describe('the validity boundary decided in M5.1 (TD-015)', () => {
    it('refuses a credential issued in the second before the sign-out, and accepts one issued in the same second', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const signingOut = await issueSession(clock.now());
      clock.advanceSeconds(10);
      const sameSecond = await issueSession(clock.now());
      clock.advanceMilliseconds(500);
      const previousSecond = await issueSession(new Date(clock.now().getTime() - 1500));

      await signOut(app, signingOut).expect(204);

      expect((await asAdmin(app, ME_PATH, previousSecond).expect(401)).body).toEqual(
        SESSION_EXPIRED,
      );
      expect((await asAdmin(app, ME_PATH, signingOut).expect(401)).body).toEqual(SESSION_EXPIRED);
      // Documented cost: under one second, the second of the sign-out itself.
      await asAdmin(app, ME_PATH, sameSecond).expect(200);
    });

    it('accepts a session that is signed in after the sign-out second, with no waiting', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const first = await issueSession(clock.now());
      clock.advanceSeconds(5);
      await signOut(app, first).expect(204);
      clock.advanceSeconds(1);

      const login = await signIn(app, PASSWORD).expect(200);

      await asAdmin(app, ME_PATH, credentialsOf(login)).expect(200);
    });

    it('never moves the validity moment backwards', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);
      await signOut(app, credentials).expect(204);
      const moment = (await storedUser()).sessionsValidFrom;
      const fresh = await issueSession(clock.now());
      clock.advanceSeconds(-5);

      // The clock went back (another server, a correction). The moment must not.
      await signOut(app, fresh).expect(204);

      expect((await storedUser()).sessionsValidFrom.getTime()).toBeGreaterThanOrEqual(
        moment.getTime(),
      );
    });
  });

  describe('cross-site protection (TD-030)', () => {
    const refusals: [string, (app: App, cookies: Credentials) => request.Test][] = [
      ['a missing origin', (app, cookies) => signOut(app, cookies, null)],
      ['another origin', (app, cookies) => signOut(app, cookies, 'https://evil.example')],
      ['the origin null', (app, cookies) => signOut(app, cookies, 'null')],
      [
        'a subdomain origin',
        (app, cookies) => signOut(app, cookies, 'https://sub.portfolio.example'),
      ],
      [
        'a cross-site fetch',
        (app, cookies) => signOut(app, cookies, SITE).set('Sec-Fetch-Site', 'cross-site'),
      ],
      [
        'a same-site fetch',
        (app, cookies) => signOut(app, cookies, SITE).set('Sec-Fetch-Site', 'same-site'),
      ],
    ];

    it.each(refusals)(
      'refuses %s with 403 FORBIDDEN, ends nothing, and clears nothing',
      async (_name, send) => {
        await seedUser();
        const { app, clock } = createAuthApp();
        const credentials = await issueSession(clock.now());
        clock.advanceSeconds(5);
        const before = (await storedUser()).sessionsValidFrom;

        const response = await send(app, credentials).expect(403);

        expect(response.body).toEqual(FORBIDDEN);
        expect(cookiesOf(response)).toEqual([]);
        expect((await storedUser()).sessionsValidFrom).toEqual(before);
        await asAdmin(app, ME_PATH, credentials).expect(200);
      },
    );

    it('logs the refusal as a security event with its reason and no value the client sent', async () => {
      await seedUser();
      const { app, entries, output } = createAuthApp();

      await signOut(app, {}, 'https://evil.example').expect(403);

      expect(eventsNamed(entries, 'cross_site_request_refused')).toEqual([
        expect.objectContaining({
          level: 'warn',
          category: 'security',
          reason: 'origin_mismatch',
        }),
      ]);
      expect(output()).not.toContain('evil.example');
    });

    it('accepts the site’s own origin, with or without a fetch-site header that says same-origin', async () => {
      await seedUser();
      const { app } = createAuthApp();

      await signOut(app).expect(204);
      await signOut(app).set('Sec-Fetch-Site', 'same-origin').expect(204);
    });

    it('does not answer a read at the sign-out address as a sign-out', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(5);

      const response = await request(app)
        .get(LOGOUT_PATH)
        .set('Cookie', cookieHeader(credentials))
        .expect(405);

      expect(response.body.error.code).toBe('METHOD_NOT_ALLOWED');
      await asAdmin(app, ME_PATH, credentials).expect(200);
    });
  });

  describe('logging', () => {
    it('writes one session_ended entry with the reason sign_out, and the request identifier', async () => {
      await seedUser();
      const { app, clock, entries } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(5);

      await signOut(app, credentials).expect(204);

      expect(eventsNamed(entries, 'session_ended')).toEqual([
        expect.objectContaining({
          level: 'info',
          category: 'security',
          reason: 'sign_out',
          requestId: REQUEST_ID,
        }),
      ]);
    });

    it('writes no session_ended entry when no session existed, and no refusal for a visitor with no credential', async () => {
      await seedUser();
      const { app, entries } = createAuthApp();

      await signOut(app).expect(204);

      expect(eventsNamed(entries, 'session_ended')).toEqual([]);
      expect(eventsNamed(entries, 'session_refused')).toEqual([]);
    });

    it('writes session_refused, with the reason and no credential, for a credential that was presented and refused', async () => {
      await seedUser();
      const { app, clock, entries, output } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(5);

      await signOut(app, { access: tamper(credentials.access) }).expect(204);
      await signOut(app, credentials).expect(204);
      await signOut(app, credentials).expect(204);

      expect(eventsNamed(entries, 'session_refused')).toEqual([
        expect.objectContaining({ level: 'warn', kind: 'access', reason: 'invalid' }),
        expect.objectContaining({ level: 'info', kind: 'access', reason: 'revoked' }),
      ]);
      expect(eventsNamed(entries, 'session_ended')).toHaveLength(1);
      expectNoLeak(output(), [credentials]);
    });

    it('never writes a password, a hash, a credential, a cookie, a secret, or the email', async () => {
      await seedUser();
      const { app, clock, output } = createAuthApp();
      const login = await signIn(app, PASSWORD).expect(200);
      const copied = credentialsOf(login);
      clock.advanceSeconds(5);

      await signOut(app, copied).expect(204);
      await signOut(app, copied).expect(204);
      await signOut(app, { access: tamper(copied.access) }).expect(204);

      expectNoLeak(output(), [copied]);
    });
  });
});

// ---------------------------------------------------------------------------------------------
// AUTH-05: password change
// ---------------------------------------------------------------------------------------------

describe('AUTH-05 password change', () => {
  describe('success', () => {
    it('answers 204 with no body, sets both new cookies, and is never stored', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      const response = await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);

      expect(response.text).toBe('');
      expect(response.headers['content-type']).toBeUndefined();
      expect(response.headers['cache-control']).toBe('no-store');
      expect(cookiesOf(response)).toHaveLength(2);
    });

    it('stores the new password as an Argon2id hash that verifies, and the old one no longer does', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);

      const { passwordHash: stored } = await storedUser();
      expect(stored).toMatch(/^\$argon2id\$/);
      expect(stored).not.toBe(passwordHash);
      expect(stored).not.toContain(NEW_PASSWORD);
      expect((await verifyPassword(stored, NEW_PASSWORD)).isValid).toBe(true);
      expect((await verifyPassword(stored, PASSWORD)).isValid).toBe(false);
    });

    it('requires the new password at the next sign-in, and refuses the old one', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);
      await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);
      clock.advanceSeconds(1);

      const old = await signIn(app, PASSWORD).expect(401);
      expect(old.body.error.code).toBe('INVALID_CREDENTIALS');
      const fresh = await signIn(app, NEW_PASSWORD).expect(200);

      await asAdmin(app, ME_PATH, credentialsOf(fresh)).expect(200);
    });

    it('moves the validity moment to the moment of the change', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);

      expect((await storedUser()).sessionsValidFrom).toEqual(clock.now());
    });

    it('sets the new cookies with the attributes of every session cookie, and lives of their own', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      const response = await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);

      const access = attributesOf(cookieNamed(response, 'access_credential'));
      const renewal = attributesOf(cookieNamed(response, 'renewal_credential'));
      expect(access).toEqual(
        expect.arrayContaining(['Path=/api/v1', 'HttpOnly', 'Secure', 'SameSite=Strict']),
      );
      expect(renewal).toEqual(
        expect.arrayContaining([
          'Path=/api/v1/auth/refresh',
          'HttpOnly',
          'Secure',
          'SameSite=Strict',
        ]),
      );
      expect(access).toContain(`Max-Age=${SESSION.accessTokenTtlSeconds}`);
      expect(renewal).toContain(`Max-Age=${SESSION.inactivityLimitSeconds}`);
      for (const attributes of [access, renewal]) {
        expect(attributes.some((attribute) => attribute.startsWith('Domain'))).toBe(false);
      }
    });

    it('accepts a new password of exactly 12 characters, and counts an emoji as one character', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      const twelve = await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: 'abcdefghijkl',
      }).expect(204);
      clock.advanceSeconds(1);
      await changePassword(app, credentialsOf(twelve), {
        currentPassword: 'abcdefghijkl',
        newPassword: '🔐'.repeat(12),
      }).expect(204);
    });

    it('uses the passwords exactly as typed, with no trimming', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);
      const spaced = `  ${NEW_PASSWORD}  `;

      await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: spaced,
      }).expect(204);

      const { passwordHash: stored } = await storedUser();
      expect((await verifyPassword(stored, spaced)).isValid).toBe(true);
      expect((await verifyPassword(stored, NEW_PASSWORD)).isValid).toBe(false);
    });
  });

  describe('the requesting session continues', () => {
    it('works on the very next request with the cookies the change set, and keeps working', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      const response = await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);
      const continued = credentialsOf(response);

      const me = await asAdmin(app, ME_PATH, continued).expect(200);
      expect(me.body).toEqual({ data: { id: ADMIN_ID, email: EMAIL } });
      await asAdmin(app, STAND_IN_PATH, continued).expect(200);
      clock.advanceSeconds(SESSION.accessTokenTtlSeconds - 1);
      await asAdmin(app, ME_PATH, continued).expect(200);
    });

    it('can be renewed after the access credential ends, with the new renewal credential', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);
      const response = await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);
      const continued = credentialsOf(response);
      clock.advanceSeconds(SESSION.accessTokenTtlSeconds + 1);
      expect((await asAdmin(app, ME_PATH, continued).expect(401)).body).toEqual(SESSION_EXPIRED);

      const renewed = await renew(app, continued).expect(204);

      await asAdmin(app, ME_PATH, credentialsOf(renewed)).expect(200);
    });

    it('issues credentials that name the Admin, with a session that starts at the change', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(
        new Date(clock.now().getTime() - 3600_000),
        clock.now(),
      );
      clock.advanceSeconds(10);

      const response = await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);
      const issued = credentialsOf(response);

      const access = await verifyAccessCredential(issued.access, SESSION, clock.now());
      const renewal = await verifyRenewalCredential(issued.renewal, SESSION, clock.now());
      expect(access.isValid && access.claims.adminId).toBe(ADMIN_ID);
      expect(access.isValid && access.claims.issuedAt).toEqual(
        new Date(Math.floor(clock.now().getTime() / 1000) * 1000),
      );
      expect(renewal.isValid && renewal.claims.adminId).toBe(ADMIN_ID);
      expect(renewal.isValid && renewal.claims.sessionStartedAt).toEqual(
        new Date(Math.floor(clock.now().getTime() / 1000) * 1000),
      );
    });

    it('issues credentials that are different from the ones the request carried', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      const response = await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);

      expect(credentialsOf(response).access).not.toBe(credentials.access);
      expect(credentialsOf(response).renewal).not.toBe(credentials.renewal);
    });
  });

  describe('every other session ends', () => {
    it('gives a second session SESSION_EXPIRED on its next request, and on renewal', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const current = await issueSession(clock.now());
      clock.advanceSeconds(2);
      const other = await issueSession(clock.now());
      clock.advanceSeconds(8);
      await asAdmin(app, ME_PATH, other).expect(200);

      await changePassword(app, current, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);

      expect((await asAdmin(app, ME_PATH, other).expect(401)).body).toEqual(SESSION_EXPIRED);
      expect((await asAdmin(app, STAND_IN_PATH, other).expect(401)).body).toEqual(SESSION_EXPIRED);
      const renewal = await renew(app, other).expect(401);
      expect(renewal.body).toEqual(SESSION_EXPIRED);
      expect(cookiesOf(renewal)).toEqual([]);
    });

    it('ends the copies of the requesting session’s own old credentials too', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const current = await issueSession(clock.now());
      const copy = { ...current };
      clock.advanceSeconds(10);
      await changePassword(app, current, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);

      expect((await asAdmin(app, ME_PATH, copy).expect(401)).body).toEqual(SESSION_EXPIRED);
      expect((await renew(app, copy).expect(401)).body).toEqual(SESSION_EXPIRED);
    });

    it('does not end the other sessions when the change is refused', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const current = await issueSession(clock.now());
      const other = await issueSession(clock.now());
      clock.advanceSeconds(10);
      const before = (await storedUser()).sessionsValidFrom;

      await changePassword(app, current, {
        currentPassword: WRONG_PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(422);
      await changePassword(app, current, {
        currentPassword: PASSWORD,
        newPassword: 'short',
      }).expect(422);

      expect((await storedUser()).sessionsValidFrom).toEqual(before);
      await asAdmin(app, ME_PATH, other).expect(200);
      await asAdmin(app, ME_PATH, current).expect(200);
    });
  });

  describe('failures of the contract', () => {
    it('answers 422 VALIDATION_FAILED with the detail INCORRECT for a wrong current password, and changes nothing', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      const response = await changePassword(app, credentials, {
        currentPassword: WRONG_PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(422);

      expect(response.body).toEqual(validationFailed([INCORRECT]));
      expect(cookiesOf(response)).toEqual([]);
      expect(response.headers['cache-control']).toBe('no-store');
      expect((await storedUser()).passwordHash).toBe(passwordHash);
      await asAdmin(app, ME_PATH, credentials).expect(200);
    });

    it('answers 422 with PASSWORD_TOO_WEAK for a new password under 12 characters', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      const response = await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: 'elevenchars',
      }).expect(422);

      expect(response.body).toEqual(validationFailed([TOO_WEAK]));
      expect((await storedUser()).passwordHash).toBe(passwordHash);
    });

    it('answers PASSWORD_TOO_WEAK for an empty new password', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      const response = await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: '',
      }).expect(422);

      expect(response.body).toEqual(validationFailed([TOO_WEAK]));
    });

    it('counts a short password of emoji by characters, not by bytes', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      const response = await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: '🔐'.repeat(11),
      }).expect(422);

      expect(response.body).toEqual(validationFailed([TOO_WEAK]));
    });

    it('answers 422 with PASSWORD_UNCHANGED when the new password is the current one, and changes nothing', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);
      const before = (await storedUser()).sessionsValidFrom;

      const response = await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: PASSWORD,
      }).expect(422);

      expect(response.body).toEqual(validationFailed([UNCHANGED]));
      expect(cookiesOf(response)).toEqual([]);
      expect((await storedUser()).passwordHash).toBe(passwordHash);
      expect((await storedUser()).sessionsValidFrom).toEqual(before);
      await asAdmin(app, ME_PATH, credentials).expect(200);
    });

    it('names every problem at once: a wrong current password and a weak new one', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      const response = await changePassword(app, credentials, {
        currentPassword: WRONG_PASSWORD,
        newPassword: 'short',
      }).expect(422);

      expect(response.body).toEqual(validationFailed([INCORRECT, TOO_WEAK]));
    });

    it('does not report PASSWORD_UNCHANGED against a current password that is wrong', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      // The "current" password typed is wrong, and the new one is the real current one: it is a
      // different password from what was typed, but it is the stored one. Reporting UNCHANGED
      // here would tell a thief with a session that the new password is the real one.
      const response = await changePassword(app, credentials, {
        currentPassword: WRONG_PASSWORD,
        newPassword: PASSWORD,
      }).expect(422);

      expect(response.body).toEqual(validationFailed([INCORRECT]));
    });

    it('answers the same for a wrong current password whatever it looks like', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      for (const currentPassword of [WRONG_PASSWORD, `${PASSWORD} `, PASSWORD.toUpperCase(), 'x']) {
        const response = await changePassword(app, credentials, {
          currentPassword,
          newPassword: NEW_PASSWORD,
        }).expect(422);
        expect(response.body).toEqual(validationFailed([INCORRECT]));
      }
    });

    it.each([
      ['a missing current password', { newPassword: NEW_PASSWORD }, 'currentPassword'],
      [
        'an empty current password',
        { currentPassword: '', newPassword: NEW_PASSWORD },
        'currentPassword',
      ],
      ['a missing new password', { currentPassword: PASSWORD }, 'newPassword'],
      [
        'a current password that is not text',
        { currentPassword: 12345, newPassword: NEW_PASSWORD },
        'currentPassword',
      ],
      [
        'a new password that is not text',
        { currentPassword: PASSWORD, newPassword: ['x'] },
        'newPassword',
      ],
      [
        'an unknown field',
        { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, role: 'x' },
        'role',
      ],
    ] as const)(
      'answers 422 for %s, naming the field and never a value',
      async (_name, body, field) => {
        await seedUser();
        const { app, clock, output } = createAuthApp();
        const credentials = await issueSession(clock.now());
        clock.advanceSeconds(10);

        const response = await changePassword(app, credentials, body).expect(422);

        expect(response.body.error.code).toBe('VALIDATION_FAILED');
        expect(
          response.body.error.details.map((detail: { field: string }) => detail.field),
        ).toContain(field);
        expect(JSON.stringify(response.body)).not.toContain(PASSWORD);
        expect(JSON.stringify(response.body)).not.toContain(NEW_PASSWORD);
        expect((await storedUser()).passwordHash).toBe(passwordHash);
        expectNoLeak(output(), [credentials]);
      },
    );

    it('answers 415 for a body that is not JSON, 400 for JSON that cannot be read, and changes nothing', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      const notJson = await request(app)
        .put(PASSWORD_PATH)
        .set('Cookie', cookieHeader(credentials))
        .set('Origin', SITE)
        .set('Content-Type', 'text/plain')
        .send(`currentPassword=${PASSWORD}`)
        .expect(415);
      expect(notJson.body.error.code).toBe('UNSUPPORTED_CONTENT_TYPE');
      const broken = await request(app)
        .put(PASSWORD_PATH)
        .set('Cookie', cookieHeader(credentials))
        .set('Origin', SITE)
        .set('Content-Type', 'application/json')
        .send('{"currentPassword": ')
        .expect(400);
      expect(broken.body.error.code).toBe('MALFORMED_REQUEST');
      expect((await storedUser()).passwordHash).toBe(passwordHash);
    });

    it('answers 405 for a method the address does not offer', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      const response = await request(app)
        .post(PASSWORD_PATH)
        .set('Cookie', cookieHeader(credentials))
        .set('Origin', SITE)
        .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD })
        .expect(405);

      expect(response.body.error.code).toBe('METHOD_NOT_ALLOWED');
      expect((await storedUser()).passwordHash).toBe(passwordHash);
    });
  });

  describe('the session check (M5.3) is unchanged', () => {
    const body = { currentPassword: PASSWORD, newPassword: NEW_PASSWORD };

    it('answers 401 UNAUTHENTICATED with no credential, and does not touch the password', async () => {
      await seedUser();
      const { app } = createAuthApp();

      const response = await changePassword(app, {}, body).expect(401);

      expect(response.body).toEqual(UNAUTHENTICATED);
      expect((await storedUser()).passwordHash).toBe(passwordHash);
    });

    it('answers 401 UNAUTHENTICATED for a credential that is not authentic, or that is a renewal credential', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      const otherSecrets = await issueSession(clock.now(), clock.now(), OTHER_SECRETS);

      for (const access of [
        'garbage',
        tamper(credentials.access),
        otherSecrets.access,
        credentials.renewal,
      ]) {
        const response = await changePassword(app, { access }, body).expect(401);
        expect(response.body).toEqual(UNAUTHENTICATED);
      }
      expect((await storedUser()).passwordHash).toBe(passwordHash);
    });

    it('answers 401 SESSION_EXPIRED for an access credential that has ended', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(SESSION.accessTokenTtlSeconds + 1);

      const response = await changePassword(app, credentials, body).expect(401);

      expect(response.body).toEqual(SESSION_EXPIRED);
      expect((await storedUser()).passwordHash).toBe(passwordHash);
    });

    it('answers 401 SESSION_EXPIRED for a credential issued before the validity moment', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);
      await setValidityMoment(clock.now());
      clock.advanceSeconds(1);

      const response = await changePassword(app, credentials, body).expect(401);

      expect(response.body).toEqual(SESSION_EXPIRED);
      expect((await storedUser()).passwordHash).toBe(passwordHash);
    });

    it('answers 401 for the renewal credential alone, because the password address never reads it', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());

      const response = await request(app)
        .put(PASSWORD_PATH)
        .set('Cookie', cookieHeader({ renewal: credentials.renewal }))
        .set('Origin', SITE)
        .send(body)
        .expect(401);

      expect(response.body).toEqual(UNAUTHENTICATED);
      expect((await storedUser()).passwordHash).toBe(passwordHash);
    });

    it('checks the session before the origin: a cross-origin request with no session is 401, with a session 403', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      const without = await changePassword(app, {}, body, 'https://evil.example').expect(401);
      const withSession = await changePassword(
        app,
        credentials,
        body,
        'https://evil.example',
      ).expect(403);

      expect(without.body).toEqual(UNAUTHENTICATED);
      expect(withSession.body).toEqual(FORBIDDEN);
      expect((await storedUser()).passwordHash).toBe(passwordHash);
    });
  });

  describe('cross-site protection (TD-030)', () => {
    const body = { currentPassword: PASSWORD, newPassword: NEW_PASSWORD };
    const refusals: [string, (app: App, cookies: Credentials) => request.Test][] = [
      ['a missing origin', (app, cookies) => changePassword(app, cookies, body, null)],
      [
        'another origin',
        (app, cookies) => changePassword(app, cookies, body, 'https://evil.example'),
      ],
      ['the origin null', (app, cookies) => changePassword(app, cookies, body, 'null')],
      [
        'a cross-site fetch',
        (app, cookies) =>
          changePassword(app, cookies, body, SITE).set('Sec-Fetch-Site', 'cross-site'),
      ],
      [
        'a fetch that is not same-origin',
        (app, cookies) => changePassword(app, cookies, body, SITE).set('Sec-Fetch-Site', 'none'),
      ],
    ];

    it.each(refusals)(
      'refuses %s with 403 FORBIDDEN, changes nothing, and issues nothing',
      async (_name, send) => {
        await seedUser();
        const { app, clock } = createAuthApp();
        const credentials = await issueSession(clock.now());
        const other = await issueSession(clock.now());
        clock.advanceSeconds(10);
        const before = (await storedUser()).sessionsValidFrom;

        const response = await send(app, credentials).expect(403);

        expect(response.body).toEqual(FORBIDDEN);
        expect(cookiesOf(response)).toEqual([]);
        expect((await storedUser()).passwordHash).toBe(passwordHash);
        expect((await storedUser()).sessionsValidFrom).toEqual(before);
        await asAdmin(app, ME_PATH, other).expect(200);
      },
    );

    it('accepts the site’s own origin with a same-origin fetch', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      await changePassword(app, credentials, body).set('Sec-Fetch-Site', 'same-origin').expect(204);
    });
  });

  describe('rate limiting (TD-027)', () => {
    const body = { currentPassword: WRONG_PASSWORD, newPassword: NEW_PASSWORD };

    it('answers 429 TOO_MANY_REQUESTS with Retry-After once the limit is reached, before anything else is checked', async () => {
      await seedUser();
      const { app, clock } = createAuthApp({ passwordLimit: { max: 2, windowSeconds: 900 } });
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      await changePassword(app, credentials, body).expect(422);
      await changePassword(app, credentials, body).expect(422);
      // A correct request is refused too: the limit comes before the password is looked at.
      const limited = await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(429);

      expect(limited.body.error.code).toBe('TOO_MANY_REQUESTS');
      expect(Number(limited.headers['retry-after'])).toBeGreaterThanOrEqual(1);
      expect(Number(limited.headers['retry-after'])).toBeLessThanOrEqual(900);
      expect((await storedUser()).passwordHash).toBe(passwordHash);
    });

    it('counts every request, including ones with no session and ones from another origin', async () => {
      await seedUser();
      const { app } = createAuthApp({ passwordLimit: { max: 2, windowSeconds: 900 } });

      await changePassword(app, {}, body).expect(401);
      await changePassword(app, {}, body, 'https://evil.example').expect(401);
      await changePassword(app, {}, body).expect(429);
    });

    it('writes one rate_limit_triggered entry for the group password, with no address', async () => {
      await seedUser();
      const { app, entries, output } = createAuthApp({
        passwordLimit: { max: 1, windowSeconds: 900 },
      });

      await changePassword(app, {}, body).expect(401);
      await changePassword(app, {}, body).expect(429);

      expect(eventsNamed(entries, 'rate_limit_triggered')).toEqual([
        expect.objectContaining({
          level: 'warn',
          category: 'security',
          group: 'password',
          limit: 1,
          windowSeconds: 900,
        }),
      ]);
      expect(output()).not.toContain('127.0.0.1');
    });

    it('keeps its counters apart from sign-in, renewal, and sign-out', async () => {
      await seedUser();
      const { app, clock } = createAuthApp({ passwordLimit: { max: 1, windowSeconds: 900 } });
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      await signOut(app).expect(204);
      await signOut(app).expect(204);
      await signIn(app, WRONG_PASSWORD).expect(401);
      await renew(app, credentials).expect(204);
      await changePassword(app, credentials, body).expect(422);
      await changePassword(app, credentials, body).expect(429);
    });

    it('does not limit sign-out with the password limit', async () => {
      await seedUser();
      const { app } = createAuthApp({ passwordLimit: { max: 1, windowSeconds: 900 } });

      for (let attempt = 0; attempt < 5; attempt += 1) await signOut(app).expect(204);
    });
  });

  describe('the validity boundary decided in M5.1 (TD-015)', () => {
    it('keeps the requesting session working when the change and its credentials share a second with the session', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceMilliseconds(400);

      const response = await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);

      await asAdmin(app, ME_PATH, credentialsOf(response)).expect(200);
      await renew(app, credentialsOf(response)).expect(204);
    });

    it('refuses a session issued in the second before the change, and accepts one issued in the same second', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const requesting = await issueSession(clock.now());
      clock.advanceSeconds(10);
      const sameSecond = await issueSession(clock.now());
      const previousSecond = await issueSession(new Date(clock.now().getTime() - 1000));
      clock.advanceMilliseconds(500);

      await changePassword(app, requesting, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);

      expect((await asAdmin(app, ME_PATH, previousSecond).expect(401)).body).toEqual(
        SESSION_EXPIRED,
      );
      // Documented cost: under one second, the second of the change itself.
      await asAdmin(app, ME_PATH, sameSecond).expect(200);
    });

    it('two changes in the same second both leave their own session working', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      const first = await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);
      const second = await changePassword(app, credentialsOf(first), {
        currentPassword: NEW_PASSWORD,
        newPassword: 'Third-Canary-Passw0rd-00001',
      }).expect(204);

      await asAdmin(app, ME_PATH, credentialsOf(second)).expect(200);
      expect((await storedUser()).sessionsValidFrom).toEqual(clock.now());
    });
  });

  describe('replay', () => {
    it('refuses the same request sent again: the old password is no longer the current one', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);
      const body = { currentPassword: PASSWORD, newPassword: NEW_PASSWORD };
      await changePassword(app, credentials, body).expect(204);

      // The captured request, with the captured cookies: the session is over.
      const withOldCookies = await changePassword(app, credentials, body).expect(401);
      expect(withOldCookies.body).toEqual(SESSION_EXPIRED);
    });

    it('refuses a captured body replayed with the new cookies, and keeps the new password', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);
      const body = { currentPassword: PASSWORD, newPassword: NEW_PASSWORD };
      const changed = await changePassword(app, credentials, body).expect(204);
      const stored = (await storedUser()).passwordHash;

      const replay = await changePassword(app, credentialsOf(changed), body).expect(422);

      expect(replay.body).toEqual(validationFailed([INCORRECT]));
      expect((await storedUser()).passwordHash).toBe(stored);
    });

    it('does not let a credential copied before the change change the password again', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const stolen = await issueSession(clock.now());
      const owner = await issueSession(clock.now());
      clock.advanceSeconds(10);
      await changePassword(app, owner, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);
      const stored = (await storedUser()).passwordHash;

      const response = await changePassword(app, stolen, {
        currentPassword: NEW_PASSWORD,
        newPassword: 'Thief-Canary-Passw0rd-99999',
      }).expect(401);

      expect(response.body).toEqual(SESSION_EXPIRED);
      expect((await storedUser()).passwordHash).toBe(stored);
    });

    it('does not let a session that signed out change the password', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);
      await signOut(app, credentials).expect(204);

      const response = await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(401);

      expect(response.body).toEqual(SESSION_EXPIRED);
      expect((await storedUser()).passwordHash).toBe(passwordHash);
    });

    it('survives two simultaneous changes from one session: one password is stored and every cookie set works', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);
      const first = 'Simultaneous-One-Passw0rd-1';
      const second = 'Simultaneous-Two-Passw0rd-2';

      const [a, b] = await Promise.all([
        changePassword(app, credentials, { currentPassword: PASSWORD, newPassword: first }),
        changePassword(app, credentials, { currentPassword: PASSWORD, newPassword: second }),
      ]);

      expect([a.status, b.status]).toEqual([204, 204]);
      const { passwordHash: stored } = await storedUser();
      const matchesFirst = (await verifyPassword(stored, first)).isValid;
      const matchesSecond = (await verifyPassword(stored, second)).isValid;
      expect(matchesFirst !== matchesSecond).toBe(true);
      await asAdmin(app, ME_PATH, credentialsOf(a)).expect(200);
      await asAdmin(app, ME_PATH, credentialsOf(b)).expect(200);
    });
  });

  describe('logging', () => {
    it('writes password_changed and session_ended (password_changed), with the request identifier', async () => {
      await seedUser();
      const { app, clock, entries } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);

      expect(eventsNamed(entries, 'password_changed')).toEqual([
        expect.objectContaining({ level: 'info', category: 'security', requestId: REQUEST_ID }),
      ]);
      expect(eventsNamed(entries, 'session_ended')).toEqual([
        expect.objectContaining({
          level: 'info',
          category: 'security',
          reason: 'password_changed',
        }),
      ]);
      expect(eventsNamed(entries, 'password_change_refused')).toEqual([]);
    });

    it('writes a warning password_change_refused for a wrong current password, and no success entry', async () => {
      await seedUser();
      const { app, clock, entries } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      await changePassword(app, credentials, {
        currentPassword: WRONG_PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(422);

      expect(eventsNamed(entries, 'password_change_refused')).toEqual([
        expect.objectContaining({ level: 'warn', category: 'security', requestId: REQUEST_ID }),
      ]);
      expect(eventsNamed(entries, 'password_changed')).toEqual([]);
      expect(eventsNamed(entries, 'session_ended')).toEqual([]);
    });

    it('writes no security entry for a weak or unchanged new password: those are ordinary validation', async () => {
      await seedUser();
      const { app, clock, entries } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: 'short',
      }).expect(422);
      await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: PASSWORD,
      }).expect(422);

      expect(eventsNamed(entries, 'password_change_refused')).toEqual([]);
      expect(eventsNamed(entries, 'password_changed')).toEqual([]);
    });

    it('never writes a password, a hash, a credential, a cookie, a secret, or the email, on any outcome', async () => {
      await seedUser();
      const { app, clock, output } = createAuthApp({
        passwordLimit: { max: 6, windowSeconds: 900 },
      });
      const login = await signIn(app, PASSWORD).expect(200);
      const signedIn = credentialsOf(login);
      clock.advanceSeconds(10);

      const wrong = await changePassword(app, signedIn, {
        currentPassword: WRONG_PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(422);
      await changePassword(app, signedIn, {
        currentPassword: PASSWORD,
        newPassword: 'short',
      }).expect(422);
      await changePassword(app, signedIn, {
        currentPassword: PASSWORD,
        newPassword: PASSWORD,
      }).expect(422);
      const changed = await changePassword(app, signedIn, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);
      const replayed = await changePassword(app, signedIn, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(401);
      await changePassword(
        app,
        { access: tamper(signedIn.access) },
        {
          currentPassword: PASSWORD,
          newPassword: NEW_PASSWORD,
        },
      ).expect(401);

      expectNoLeak(output(), [signedIn, credentialsOf(changed)]);
      for (const response of [wrong, replayed]) {
        expect(JSON.stringify(response.body)).not.toContain(PASSWORD);
        expect(JSON.stringify(response.body)).not.toContain(WRONG_PASSWORD);
        expect(JSON.stringify(response.body)).not.toContain('$argon2id');
      }
    });
  });

  describe('responses carry no credential, hash, or password', () => {
    it('sets a credential only in cookies, never in a body or a header other than Set-Cookie', async () => {
      await seedUser();
      const { app, clock } = createAuthApp();
      const credentials = await issueSession(clock.now());
      clock.advanceSeconds(10);

      const response = await changePassword(app, credentials, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      }).expect(204);
      const issued = credentialsOf(response);

      const everythingButCookies = JSON.stringify({
        body: response.body,
        text: response.text,
        headers: { ...response.headers, 'set-cookie': undefined },
      });
      for (const value of [issued.access, issued.renewal, PASSWORD, NEW_PASSWORD, '$argon2id']) {
        expect(everythingButCookies).not.toContain(value);
      }
    });
  });
});
