import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { RateLimitsConfig } from '#config/configuration';
import { createSessionGuard } from '#middleware/session-guard';
import { createAuthService } from '#modules/auth/auth.service';
import { SYSTEM_USER_ID, UserModel } from '#modules/users/users.model';
import { userRepository } from '#modules/users/users.repository';
import { createUserService } from '#modules/users/users.service';
import { createAuditLog } from '#utils/audit-log';
import { hashPassword } from '#utils/password-protection';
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
 * The session guard, AUTH-02 (renewal) and AUTH-04 (current user), M5.3, through the real
 * application: the real pipeline, the real guard, the real routes, the real services, and a real
 * database engine. Only the clock is replaceable, so expiry is reached without waiting.
 *
 * Credentials are issued directly by the M5.1 module where a test needs one at a chosen moment, and
 * by the real sign-in once, so the two agree.
 */
useTestDatabase();

const ME_PATH = `${AUTH_GROUP_PATH}/me`;
const LOGIN_PATH = `${AUTH_GROUP_PATH}/login`;
const STAND_IN_PATH = `${ADMIN_GROUP_PATH}/stand-in`;
const SITE = createTestPipelineConfig().siteUrl;
const ADMIN_ID = SYSTEM_USER_ID.toHexString();

// Distinctive values, so that finding one anywhere in a log or a body is a certain leak.
const EMAIL = 'owner@portfolio.test';
const PASSWORD = 'Canary-Passw0rd-XYZ-98765';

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

const MINUTE = 60;
const HOUR = 60 * MINUTE;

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
  };
  return clock;
}
type Clock = ReturnType<typeof createClock>;

interface SessionAppOptions {
  clock?: Clock;
  /** The settings the server runs with, when they differ from the ones credentials were issued with. */
  session?: SessionCredentialSettings;
  renewalLimit?: { max: number; windowSeconds: number };
}

function createSessionApp({
  clock = createClock(),
  renewalLimit,
  session = SESSION,
}: SessionAppOptions = {}) {
  const memory = createMemoryLogger();
  const userService = createUserService({
    auditLog: createAuditLog(memory.logger),
    now: clock.now,
  });
  const authService = createAuthService({ userService, session, now: clock.now });

  const generous = { max: 1000, windowSeconds: 60 };
  const rateLimits: RateLimitsConfig = {
    ...createTestPipelineConfig().rateLimits,
    renewal: renewalLimit ?? generous,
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
      groups.adminRoutes.post('/stand-in', (_req, res) => void res.status(201).send('changed'));
    },
  });
  return { app, clock, ...memory };
}
type App = ReturnType<typeof createSessionApp>['app'];

/** The validity moment starts long before the test clock, so only a test that moves it ends sessions. */
const seedUser = () =>
  userRepository.create({
    email: EMAIL,
    passwordHash,
    sessionsValidFrom: new Date('2026-01-01T00:00:00.000Z'),
  });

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
  adminId: string = ADMIN_ID,
): Promise<Credentials> {
  const [access, renewal] = await Promise.all([
    issueAccessCredential({ adminId, now: issuedAt }, settings),
    issueRenewalCredential({ adminId, now: issuedAt, sessionStartedAt: startedAt }, settings),
  ]);
  return { access: access.value, renewal: renewal.value };
}

const cookieHeader = (cookies: { access?: string; renewal?: string }): string[] => [
  ...(cookies.access === undefined ? [] : [`access_credential=${cookies.access}`]),
  ...(cookies.renewal === undefined ? [] : [`renewal_credential=${cookies.renewal}`]),
];

const asAdmin = (app: App, path: string, credentials: Credentials) =>
  request(app)
    .get(path)
    .set('Cookie', cookieHeader({ access: credentials.access }));

const renew = (
  app: App,
  cookies: { renewal?: string; access?: string },
  origin: string | null = SITE,
) => {
  const pending = request(app).post(RENEWAL_PATH).set('Cookie', cookieHeader(cookies));
  return origin === null ? pending : pending.set('Origin', origin);
};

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

/** Changes one character in the middle of the signature, so the signature no longer matches. */
function tamper(credential: string): string {
  const [header, payload, signature] = credential.split('.') as [string, string, string];
  const middle = Math.floor(signature.length / 2);
  const replacement = signature[middle] === 'A' ? 'B' : 'A';
  return `${header}.${payload}.${signature.slice(0, middle)}${replacement}${signature.slice(middle + 1)}`;
}

const withoutRequestId = (body: { error: Record<string, unknown> }) => ({
  error: { ...body.error, requestId: undefined },
});

// ---------------------------------------------------------------------------------------------
// The admin session guard
// ---------------------------------------------------------------------------------------------

describe('admin session guard', () => {
  it('lets a request with a valid access credential reach the route', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const response = await asAdmin(app, STAND_IN_PATH, credentials).expect(200);

    expect(response.text).toBe('reached');
  });

  it('answers 401 UNAUTHENTICATED, exactly as the contract says, when there is no credential', async () => {
    await seedUser();
    const { app } = createSessionApp();

    const response = await request(app).get(STAND_IN_PATH).expect(401);

    expect(response.body).toEqual(UNAUTHENTICATED);
    expect(Object.keys(response.body.error).sort()).toEqual(['code', 'message', 'requestId']);
  });

  it('answers 401 SESSION_EXPIRED, exactly as the contract says, for a credential that has expired', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());
    clock.advanceSeconds(SESSION.accessTokenTtlSeconds + 1);

    const response = await asAdmin(app, STAND_IN_PATH, credentials).expect(401);

    expect(response.body).toEqual(SESSION_EXPIRED);
  });

  it('treats the second the access credential ends as expired, and the second before as valid', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    clock.advanceSeconds(SESSION.accessTokenTtlSeconds - 1);
    await asAdmin(app, STAND_IN_PATH, credentials).expect(200);

    clock.advanceSeconds(1);
    const response = await asAdmin(app, STAND_IN_PATH, credentials).expect(401);
    expect(response.body.error.code).toBe('SESSION_EXPIRED');
  });

  it('answers UNAUTHENTICATED for a tampered credential', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const response = await asAdmin(app, STAND_IN_PATH, {
      ...credentials,
      access: tamper(credentials.access),
    }).expect(401);

    expect(response.body).toEqual(UNAUTHENTICATED);
  });

  it('answers UNAUTHENTICATED for a credential signed with another secret', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const forged = await issueSession(clock.now(), clock.now(), OTHER_SECRETS);

    const response = await asAdmin(app, STAND_IN_PATH, forged).expect(401);

    expect(response.body).toEqual(UNAUTHENTICATED);
  });

  it.each(['', 'garbage', 'a.b.c', '....'])(
    'answers UNAUTHENTICATED for the value "%s"',
    async (value) => {
      await seedUser();
      const { app } = createSessionApp();

      const response = await request(app)
        .get(STAND_IN_PATH)
        .set('Cookie', [`access_credential=${value}`])
        .expect(401);

      expect(response.body).toEqual(UNAUTHENTICATED);
    },
  );

  it('refuses a renewal credential presented as an access credential', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const response = await asAdmin(app, STAND_IN_PATH, {
      ...credentials,
      access: credentials.renewal,
    }).expect(401);

    expect(response.body).toEqual(UNAUTHENTICATED);
  });

  it('ignores the renewal cookie: it is not a session', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const response = await request(app)
      .get(STAND_IN_PATH)
      .set('Cookie', cookieHeader({ renewal: credentials.renewal }))
      .expect(401);

    expect(response.body).toEqual(UNAUTHENTICATED);
  });

  it('answers SESSION_EXPIRED for a credential issued before the validity moment', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());
    clock.advanceSeconds(10);
    await setValidityMoment(clock.now());

    const response = await asAdmin(app, STAND_IN_PATH, credentials).expect(401);

    expect(response.body).toEqual(SESSION_EXPIRED);
  });

  it('accepts a credential issued in the same second as the validity moment', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    await setValidityMoment(new Date(clock.now().getTime() + 400));
    const credentials = await issueSession(clock.now());

    await asAdmin(app, STAND_IN_PATH, credentials).expect(200);
  });

  it('answers SESSION_EXPIRED for an authentic credential that names no Admin', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const stranger = await issueSession(
      clock.now(),
      clock.now(),
      SESSION,
      'ffffffffffffffffffffffff',
    );

    const response = await asAdmin(app, STAND_IN_PATH, stranger).expect(401);

    expect(response.body).toEqual(SESSION_EXPIRED);
  });

  it('answers SESSION_EXPIRED for an authentic credential when no Admin exists at all', async () => {
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const response = await asAdmin(app, STAND_IN_PATH, credentials).expect(401);

    expect(response.body).toEqual(SESSION_EXPIRED);
  });

  it('protects an admin address that matches no route, and every method', async () => {
    await seedUser();
    const { app } = createSessionApp();

    for (const method of ['get', 'post', 'put', 'patch', 'delete', 'options'] as const) {
      const response = await request(app)[method](`${ADMIN_GROUP_PATH}/never-registered`);
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('protects an admin address however it is written', async () => {
    await seedUser();
    const { app } = createSessionApp();

    for (const path of [
      '/API/V1/ADMIN/stand-in',
      '/api/v1/admin/stand-in/',
      '/api/v1/Admin/Stand-In',
    ]) {
      const response = await request(app).get(path).expect(401);
      expect(response.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('does not guard the public sign-in route', async () => {
    await seedUser();
    const { app } = createSessionApp();

    const response = await request(app)
      .post(LOGIN_PATH)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ email: EMAIL, password: PASSWORD }))
      .expect(200);

    expect(response.body.data.user.email).toBe(EMAIL);
  });
});

// ---------------------------------------------------------------------------------------------
// Cross-site protection (TD-030)
// ---------------------------------------------------------------------------------------------

describe('cross-site protection of cookie-carried writes', () => {
  it('refuses a data-changing admin request from another origin with 403 FORBIDDEN', async () => {
    await seedUser();
    const { app, clock, entries } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const response = await request(app)
      .post(STAND_IN_PATH)
      .set('Cookie', cookieHeader({ access: credentials.access }))
      .set('Origin', 'https://evil.example')
      .expect(403);

    expect(response.body).toEqual(FORBIDDEN);
    expect(entries.filter((entry) => entry.event === 'cross_site_request_refused')).toHaveLength(1);
  });

  it('refuses a data-changing admin request that states no origin', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const response = await request(app)
      .post(STAND_IN_PATH)
      .set('Cookie', cookieHeader({ access: credentials.access }))
      .expect(403);

    expect(response.body).toEqual(FORBIDDEN);
  });

  it('refuses a request whose fetch-site header says it came from another site', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    await request(app)
      .post(STAND_IN_PATH)
      .set('Cookie', cookieHeader({ access: credentials.access }))
      .set('Origin', SITE)
      .set('Sec-Fetch-Site', 'cross-site')
      .expect(403);
  });

  it('lets a data-changing admin request from the site’s own origin through', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    await request(app)
      .post(STAND_IN_PATH)
      .set('Cookie', cookieHeader({ access: credentials.access }))
      .set('Origin', SITE)
      .expect(201);
  });

  it('does not check reads', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    await asAdmin(app, STAND_IN_PATH, credentials)
      .set('Origin', 'https://evil.example')
      .expect(200);
  });

  it('checks the session first: a cross-origin write with no session is 401, not 403', async () => {
    await seedUser();
    const { app } = createSessionApp();

    const response = await request(app)
      .post(STAND_IN_PATH)
      .set('Origin', 'https://evil.example')
      .expect(401);

    expect(response.body).toEqual(UNAUTHENTICATED);
  });
});

// ---------------------------------------------------------------------------------------------
// AUTH-04, current user
// ---------------------------------------------------------------------------------------------

describe('AUTH-04: current user', () => {
  it('answers 200 with the id and the email, exactly as the contract example shows', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const response = await asAdmin(app, ME_PATH, credentials).expect(200);

    expect(response.body).toEqual({ data: { id: ADMIN_ID, email: EMAIL } });
    expect(Object.keys(response.body)).toEqual(['data']);
    expect(Object.keys(response.body.data)).toEqual(['id', 'email']);
    expect(response.body.data.id).toMatch(/^[0-9a-f]{24}$/);
  });

  it('returns the stored email, not anything the credential or the request says', async () => {
    await seedUser();
    await UserModel.collection.updateOne({}, { $set: { email: 'changed@portfolio.test' } });
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const response = await asAdmin(app, ME_PATH, credentials)
      .query({ email: 'query@x.test' })
      .expect(200);

    expect(response.body.data.email).toBe('changed@portfolio.test');
  });

  it('puts no password data, counter, block, credential, or session detail in the body or headers', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const response = await asAdmin(app, ME_PATH, credentials).expect(200);

    const text = JSON.stringify(response.body) + JSON.stringify(response.headers);
    for (const forbidden of [
      PASSWORD,
      passwordHash,
      '$argon2',
      'passwordHash',
      'failedSignInCount',
      'lockedUntil',
      'sessionsValidFrom',
      credentials.access,
      credentials.renewal,
    ]) {
      expect(text).not.toContain(forbidden);
    }
    expect(cookiesOf(response)).toEqual([]);
  });

  it('is never stored by a browser or a proxy', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const ok = await asAdmin(app, ME_PATH, credentials).expect(200);
    const refused = await request(app).get(ME_PATH).expect(401);

    expect(ok.headers['cache-control']).toBe('no-store');
    expect(refused.headers['cache-control']).toBe('no-store');
  });

  it('answers 401 UNAUTHENTICATED with no credential', async () => {
    await seedUser();
    const { app } = createSessionApp();

    const response = await request(app).get(ME_PATH).expect(401);

    expect(response.body).toEqual(UNAUTHENTICATED);
  });

  it('answers 401 SESSION_EXPIRED for an expired session', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());
    clock.advanceSeconds(SESSION.accessTokenTtlSeconds + 1);

    const response = await asAdmin(app, ME_PATH, credentials).expect(401);

    expect(response.body).toEqual(SESSION_EXPIRED);
  });

  it('answers 401 UNAUTHENTICATED for a tampered credential and for the renewal cookie alone', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const tampered = await asAdmin(app, ME_PATH, {
      ...credentials,
      access: tamper(credentials.access),
    }).expect(401);
    const renewalOnly = await request(app)
      .get(ME_PATH)
      .set('Cookie', cookieHeader({ renewal: credentials.renewal }))
      .expect(401);

    expect(tampered.body).toEqual(UNAUTHENTICATED);
    expect(renewalOnly.body).toEqual(UNAUTHENTICATED);
  });

  it('answers 401 SESSION_EXPIRED after the validity moment moves', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());
    clock.advanceSeconds(5);
    await setValidityMoment(clock.now());

    const response = await asAdmin(app, ME_PATH, credentials).expect(401);

    expect(response.body).toEqual(SESSION_EXPIRED);
  });

  it('works after a real sign-in, with the cookies that sign-in set', async () => {
    await seedUser();
    const { app } = createSessionApp();
    const login = await request(app)
      .post(LOGIN_PATH)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ email: EMAIL, password: PASSWORD }))
      .expect(200);

    const response = await request(app)
      .get(ME_PATH)
      .set('Cookie', [`access_credential=${valueOf(cookieNamed(login, 'access_credential'))}`])
      .expect(200);

    expect(response.body).toEqual({ data: { id: ADMIN_ID, email: EMAIL } });
  });

  it('only answers GET', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const response = await request(app)
      .post(ME_PATH)
      .set('Cookie', cookieHeader({ access: credentials.access }))
      .set('Origin', SITE)
      .expect(405);

    expect(response.body.error.code).toBe('METHOD_NOT_ALLOWED');
  });
});

// ---------------------------------------------------------------------------------------------
// AUTH-02, session renewal
// ---------------------------------------------------------------------------------------------

describe('AUTH-02: a successful renewal', () => {
  it('answers 204 with no body, and sets both cookies', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());
    clock.advanceSeconds(20 * MINUTE);

    const response = await renew(app, { renewal: credentials.renewal }).expect(204);

    expect(response.text).toBe('');
    expect(response.body).toEqual({});
    expect(cookiesOf(response)).toHaveLength(2);
    expect(valueOf(cookieNamed(response, 'access_credential'))).not.toBe('');
    expect(valueOf(cookieNamed(response, 'renewal_credential'))).not.toBe('');
  });

  it('issues a new access credential that opens the admin area, and a new renewal credential', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());
    clock.advanceSeconds(20 * MINUTE);

    const response = await renew(app, { renewal: credentials.renewal }).expect(204);
    const access = valueOf(cookieNamed(response, 'access_credential'));
    const renewal = valueOf(cookieNamed(response, 'renewal_credential'));

    expect(access).not.toBe(credentials.access);
    expect(renewal).not.toBe(credentials.renewal);
    await request(app).get(STAND_IN_PATH).set('Cookie', cookieHeader({ access })).expect(200);
    const claims = await verifyAccessCredential(access, SESSION, clock.now());
    expect(claims.isValid && claims.claims.adminId).toBe(ADMIN_ID);
  });

  it('keeps the original session start and moves the inactivity window forward', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const started = clock.now();
    const credentials = await issueSession(started);
    clock.advanceSeconds(HOUR);

    const response = await renew(app, { renewal: credentials.renewal }).expect(204);
    const verified = await verifyRenewalCredential(
      valueOf(cookieNamed(response, 'renewal_credential')),
      SESSION,
      clock.now(),
    );

    expect(verified.isValid).toBe(true);
    if (!verified.isValid) return;
    expect(verified.claims.sessionStartedAt).toEqual(started);
    expect(verified.claims.issuedAt).toEqual(clock.now());
    expect(verified.claims.expiresAt).toEqual(
      new Date(clock.now().getTime() + SESSION.inactivityLimitSeconds * 1000),
    );
  });

  it('keeps the session start across several renewals', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const started = clock.now();
    let renewal = (await issueSession(started)).renewal;

    for (let step = 0; step < 4; step += 1) {
      clock.advanceSeconds(HOUR);
      const response = await renew(app, { renewal }).expect(204);
      renewal = valueOf(cookieNamed(response, 'renewal_credential'));
    }

    const verified = await verifyRenewalCredential(renewal, SESSION, clock.now());
    expect(verified.isValid && verified.claims.sessionStartedAt).toEqual(started);
  });

  it('sets the cookies with the attributes of TD-016, and the renewal cookie on its own path only', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const response = await renew(app, { renewal: credentials.renewal }).expect(204);

    const access = attributesOf(cookieNamed(response, 'access_credential'));
    const renewal = attributesOf(cookieNamed(response, 'renewal_credential'));
    for (const attributes of [access, renewal]) {
      expect(attributes).toEqual(expect.arrayContaining(['HttpOnly', 'Secure', 'SameSite=Strict']));
      expect(attributes.some((attribute) => attribute.startsWith('Domain'))).toBe(false);
    }
    expect(access).toContain('Path=/api/v1');
    expect(renewal).toContain(`Path=${RENEWAL_PATH}`);
    expect(renewal).toContain('Path=/api/v1/auth/refresh');
    expect(access).toContain(`Max-Age=${SESSION.accessTokenTtlSeconds}`);
    expect(renewal).toContain(`Max-Age=${SESSION.inactivityLimitSeconds}`);
  });

  it('is never stored by a browser or a proxy', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const ok = await renew(app, { renewal: credentials.renewal }).expect(204);
    const refused = await renew(app, {}).expect(401);

    expect(ok.headers['cache-control']).toBe('no-store');
    expect(refused.headers['cache-control']).toBe('no-store');
  });

  it('renews with only the renewal cookie, whatever the access cookie says', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());
    clock.advanceSeconds(HOUR);

    await renew(app, { renewal: credentials.renewal, access: 'expired-or-garbage' }).expect(204);
  });

  it('renews a session whose access credential has already expired, which is what renewal is for', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());
    clock.advanceSeconds(SESSION.accessTokenTtlSeconds + 1);
    await asAdmin(app, STAND_IN_PATH, credentials).expect(401);

    const response = await renew(app, { renewal: credentials.renewal }).expect(204);

    await request(app)
      .get(STAND_IN_PATH)
      .set('Cookie', cookieHeader({ access: valueOf(cookieNamed(response, 'access_credential')) }))
      .expect(200);
  });

  it('renews the session that a real sign-in started', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const login = await request(app)
      .post(LOGIN_PATH)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ email: EMAIL, password: PASSWORD }))
      .expect(200);
    clock.advanceSeconds(30 * MINUTE);

    await renew(app, {
      renewal: valueOf(cookieNamed(login, 'renewal_credential')),
    }).expect(204);
  });
});

describe('AUTH-02: a renewal that is refused', () => {
  const refusedCases: [string, (clock: Clock) => Promise<{ renewal?: string }>][] = [
    ['no cookie', async () => ({})],
    ['an empty cookie', async () => ({ renewal: '' })],
    ['a value that is not a credential', async () => ({ renewal: 'not-a-credential' })],
    [
      'a tampered credential',
      async (clock) => ({ renewal: tamper((await issueSession(clock.now())).renewal) }),
    ],
    [
      'a credential signed with another secret',
      async (clock) => ({
        renewal: (await issueSession(clock.now(), clock.now(), OTHER_SECRETS)).renewal,
      }),
    ],
    [
      'an access credential in the renewal cookie',
      async (clock) => ({ renewal: (await issueSession(clock.now())).access }),
    ],
  ];

  it.each(refusedCases)(
    'answers 401 SESSION_EXPIRED, with no cookie set, for %s',
    async (_name, build) => {
      await seedUser();
      const { app, clock } = createSessionApp();

      const response = await renew(app, await build(clock)).expect(401);

      expect(response.body).toEqual(SESSION_EXPIRED);
      expect(cookiesOf(response)).toEqual([]);
    },
  );

  it('gives every refusal the same body, so a response cannot say why a credential failed', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const started = clock.now();
    const expired = await issueSession(started);
    clock.advanceSeconds(SESSION.inactivityLimitSeconds + 1);
    const bodies: unknown[] = [];

    for (const cookies of [
      {},
      { renewal: 'garbage' },
      { renewal: tamper(expired.renewal) },
      { renewal: expired.renewal },
    ]) {
      const response = await renew(app, cookies).expect(401);
      bodies.push(withoutRequestId(response.body));
    }

    expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1);
  });

  it('answers SESSION_EXPIRED once the inactivity limit has passed, and not before', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    clock.advanceSeconds(SESSION.inactivityLimitSeconds - 1);
    await renew(app, { renewal: credentials.renewal }).expect(204);

    clock.advanceSeconds(1);
    const response = await renew(app, { renewal: credentials.renewal }).expect(401);
    expect(response.body).toEqual(SESSION_EXPIRED);
  });

  it('answers SESSION_EXPIRED after a break longer than the inactivity limit, even after renewals', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const first = await issueSession(clock.now());
    clock.advanceSeconds(HOUR);
    const renewed = await renew(app, { renewal: first.renewal }).expect(204);
    const renewal = valueOf(cookieNamed(renewed, 'renewal_credential'));

    clock.advanceSeconds(SESSION.inactivityLimitSeconds + 1);
    const response = await renew(app, { renewal }).expect(401);

    expect(response.body).toEqual(SESSION_EXPIRED);
  });

  it('never carries a session past the maximum duration, however active it is', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const started = clock.now();
    let renewal = (await issueSession(started)).renewal;

    // An active Admin renews every 90 minutes, well inside the inactivity limit.
    let renewals = 0;
    while (
      clock.now().getTime() + 90 * MINUTE * 1000 <
      started.getTime() + SESSION.maxLifetimeSeconds * 1000
    ) {
      clock.advanceSeconds(90 * MINUTE);
      const response = await renew(app, { renewal }).expect(204);
      renewal = valueOf(cookieNamed(response, 'renewal_credential'));
      renewals += 1;
    }
    expect(renewals).toBeGreaterThan(10);

    // The last renewal is capped at the end of the session, not at the inactivity limit.
    const capped = await verifyRenewalCredential(renewal, SESSION, clock.now());
    expect(capped.isValid && capped.claims.expiresAt).toEqual(
      new Date(started.getTime() + SESSION.maxLifetimeSeconds * 1000),
    );

    clock.advanceSeconds(
      Math.ceil(
        (started.getTime() + SESSION.maxLifetimeSeconds * 1000 - clock.now().getTime()) / 1000,
      ),
    );
    const response = await renew(app, { renewal }).expect(401);
    expect(response.body).toEqual(SESSION_EXPIRED);
  });

  it('answers SESSION_EXPIRED for a session older than the maximum even when the credential is recent', async () => {
    await seedUser();
    // The maximum is lowered after the credential was issued: the credential has not expired (it
    // lasts the inactivity limit), but its session is older than the new maximum.
    const { app, clock, entries } = createSessionApp({
      session: { ...SESSION, maxLifetimeSeconds: HOUR },
    });
    const credentials = await issueSession(clock.now());
    clock.advanceSeconds(HOUR + 1);

    const response = await renew(app, { renewal: credentials.renewal }).expect(401);

    expect(response.body).toEqual(SESSION_EXPIRED);
    expect(entries.find((entry) => entry.event === 'session_refused')).toMatchObject({
      reason: 'past_maximum_lifetime',
    });
  });

  it('answers SESSION_EXPIRED for a credential issued before the validity moment', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());
    clock.advanceSeconds(10);
    await setValidityMoment(clock.now());

    const response = await renew(app, { renewal: credentials.renewal }).expect(401);

    expect(response.body).toEqual(SESSION_EXPIRED);
    expect(cookiesOf(response)).toEqual([]);
  });

  it('answers SESSION_EXPIRED for an authentic credential that names no Admin', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const stranger = await issueSession(
      clock.now(),
      clock.now(),
      SESSION,
      'ffffffffffffffffffffffff',
    );

    const response = await renew(app, { renewal: stranger.renewal }).expect(401);

    expect(response.body).toEqual(SESSION_EXPIRED);
  });

  it('lets a session renewed after the validity moment continue, and ends the older copy', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const old = await issueSession(clock.now());
    clock.advanceSeconds(10);
    await setValidityMoment(clock.now());
    const fresh = await issueSession(clock.now());
    clock.advanceSeconds(10);

    await renew(app, { renewal: fresh.renewal }).expect(204);
    await renew(app, { renewal: old.renewal }).expect(401);
  });
});

describe('AUTH-02: the renewal credential is accepted on its own path only', () => {
  it('is not a session on the admin group, on the current-user endpoint, or on any other path', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());
    const renewalOnly = cookieHeader({ renewal: credentials.renewal });

    for (const path of [STAND_IN_PATH, ME_PATH, `${ADMIN_GROUP_PATH}/other`]) {
      const response = await request(app).get(path).set('Cookie', renewalOnly).expect(401);
      expect(response.body).toEqual(UNAUTHENTICATED);
    }
  });

  it('is not accepted as an access credential even when it is placed in the access cookie', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    for (const path of [STAND_IN_PATH, ME_PATH]) {
      const response = await request(app)
        .get(path)
        .set('Cookie', [`access_credential=${credentials.renewal}`])
        .expect(401);
      expect(response.body).toEqual(UNAUTHENTICATED);
    }
  });

  it('is set by the server for the renewal address only, and no other cookie carries that path', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const response = await renew(app, { renewal: credentials.renewal }).expect(204);

    const paths = cookiesOf(response).map((cookie) =>
      attributesOf(cookie)
        .find((attribute) => attribute.startsWith('Path='))
        ?.slice(5),
    );
    expect(paths.sort()).toEqual(['/api/v1', '/api/v1/auth/refresh']);
  });

  it('is accepted by no other method at the renewal address', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const response = await request(app)
      .get(RENEWAL_PATH)
      .set('Cookie', cookieHeader({ renewal: credentials.renewal }))
      .expect(405);

    expect(response.body.error.code).toBe('METHOD_NOT_ALLOWED');
    expect(cookiesOf(response)).toEqual([]);
  });
});

describe('AUTH-02: cross-origin refusal', () => {
  it.each([
    ['another origin', 'https://evil.example'],
    ['a subdomain', 'https://admin.portfolio.example'],
    ['the origin null', 'null'],
  ])('answers 403 FORBIDDEN, and issues nothing, for %s', async (_name, origin) => {
    await seedUser();
    const { app, clock, entries } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const response = await renew(app, { renewal: credentials.renewal }, origin).expect(403);

    expect(response.body).toEqual(FORBIDDEN);
    expect(cookiesOf(response)).toEqual([]);
    expect(entries.filter((entry) => entry.event === 'session_renewed')).toEqual([]);
  });

  it('answers 403 FORBIDDEN when the request states no origin', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const response = await renew(app, { renewal: credentials.renewal }, null).expect(403);

    expect(response.body).toEqual(FORBIDDEN);
  });

  it('answers 403 FORBIDDEN when the fetch-site header names another site', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    await renew(app, { renewal: credentials.renewal })
      .set('Sec-Fetch-Site', 'cross-site')
      .expect(403);
  });

  it('answers a cross-origin request with the origin refusal even when the renewal credential is invalid', async () => {
    await seedUser();
    const { app } = createSessionApp();

    const response = await renew(app, { renewal: 'garbage' }, 'https://evil.example').expect(403);

    expect(response.body).toEqual(FORBIDDEN);
  });

  it('does not refuse a request from the site’s own origin that also states same-origin', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    await renew(app, { renewal: credentials.renewal })
      .set('Sec-Fetch-Site', 'same-origin')
      .expect(204);
  });
});

describe('AUTH-02: rate limiting', () => {
  it('answers 429 TOO_MANY_REQUESTS with Retry-After once the renewal limit is reached', async () => {
    await seedUser();
    const { app, clock } = createSessionApp({ renewalLimit: { max: 2, windowSeconds: 60 } });
    const credentials = await issueSession(clock.now());

    await renew(app, { renewal: credentials.renewal }).expect(204);
    await renew(app, { renewal: credentials.renewal }).expect(204);
    const blocked = await renew(app, { renewal: credentials.renewal }).expect(429);

    expect(blocked.body).toEqual({
      error: {
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many requests. Please wait a moment and try again.',
        requestId: REQUEST_ID,
      },
    });
    expect(blocked.headers['retry-after']).toMatch(/^\d+$/);
    expect(cookiesOf(blocked)).toEqual([]);
  });

  it('counts every attempt, including refused ones and cross-origin ones', async () => {
    await seedUser();
    const { app, clock } = createSessionApp({ renewalLimit: { max: 2, windowSeconds: 60 } });
    const credentials = await issueSession(clock.now());

    await renew(app, { renewal: 'garbage' }).expect(401);
    await renew(app, { renewal: credentials.renewal }, 'https://evil.example').expect(403);
    await renew(app, { renewal: credentials.renewal }).expect(429);
  });

  it('writes one security warning for the renewal group, with no address and no credential', async () => {
    await seedUser();
    const { app, clock, entries, output } = createSessionApp({
      renewalLimit: { max: 1, windowSeconds: 60 },
    });
    const credentials = await issueSession(clock.now());

    await renew(app, { renewal: credentials.renewal }).expect(204);
    await renew(app, { renewal: credentials.renewal }).expect(429);

    const warnings = entries.filter((entry) => entry.event === 'rate_limit_triggered');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ level: 'warn', category: 'security', group: 'renewal' });
    expect(output()).not.toContain(credentials.renewal);
  });

  it('keeps the renewal limit separate from the admin group’s', async () => {
    await seedUser();
    const { app, clock } = createSessionApp({ renewalLimit: { max: 1, windowSeconds: 60 } });
    const credentials = await issueSession(clock.now());

    await renew(app, { renewal: credentials.renewal }).expect(204);
    await renew(app, { renewal: credentials.renewal }).expect(429);

    await asAdmin(app, STAND_IN_PATH, credentials).expect(200);
    await asAdmin(app, ME_PATH, credentials).expect(200);
  });
});

// ---------------------------------------------------------------------------------------------
// Audit and security logs, and leakage
// ---------------------------------------------------------------------------------------------

describe('security logging', () => {
  it('writes one session_renewed entry at info level for a renewal, and no refusal entry', async () => {
    await seedUser();
    const { app, clock, entries } = createSessionApp();
    const credentials = await issueSession(clock.now());

    await renew(app, { renewal: credentials.renewal }).expect(204);

    const renewed = entries.filter((entry) => entry.event === 'session_renewed');
    expect(renewed).toHaveLength(1);
    expect(renewed[0]).toMatchObject({ level: 'info', category: 'security' });
    expect(renewed[0]?.requestId).toMatch(/^req_/);
    expect(entries.filter((entry) => entry.event === 'session_refused')).toEqual([]);
  });

  it('writes session_refused at info level for an expired renewal, with the reason and which credential', async () => {
    await seedUser();
    const { app, clock, entries } = createSessionApp();
    const credentials = await issueSession(clock.now());
    clock.advanceSeconds(SESSION.inactivityLimitSeconds + 1);

    await renew(app, { renewal: credentials.renewal }).expect(401);

    const refused = entries.filter((entry) => entry.event === 'session_refused');
    expect(refused).toHaveLength(1);
    expect(refused[0]).toMatchObject({
      level: 'info',
      category: 'security',
      kind: 'renewal',
      reason: 'expired',
    });
    expect(entries.filter((entry) => entry.event === 'session_renewed')).toEqual([]);
  });

  it('writes session_refused at warning level for a tampered credential', async () => {
    await seedUser();
    const { app, clock, entries } = createSessionApp();
    const credentials = await issueSession(clock.now());

    await renew(app, { renewal: tamper(credentials.renewal) }).expect(401);
    await asAdmin(app, STAND_IN_PATH, {
      ...credentials,
      access: tamper(credentials.access),
    }).expect(401);

    const refused = entries.filter((entry) => entry.event === 'session_refused');
    expect(refused.map((entry) => [entry.level, entry.kind, entry.reason])).toEqual([
      ['warn', 'renewal', 'invalid'],
      ['warn', 'access', 'invalid'],
    ]);
  });

  it('writes the reason for each way a session can have ended', async () => {
    await seedUser();
    const { app, clock, entries } = createSessionApp({
      session: { ...SESSION, maxLifetimeSeconds: HOUR },
    });
    const started = clock.now();
    const credentials = await issueSession(started);
    const stranger = await issueSession(started, started, SESSION, 'ffffffffffffffffffffffff');

    await asAdmin(app, STAND_IN_PATH, stranger).expect(401);
    clock.advanceSeconds(HOUR + 1);
    await renew(app, { renewal: credentials.renewal }).expect(401);
    await asAdmin(app, STAND_IN_PATH, credentials).expect(401);
    const fresh = await issueSession(clock.now());
    clock.advanceSeconds(5);
    await setValidityMoment(clock.now());
    await asAdmin(app, STAND_IN_PATH, fresh).expect(401);

    const reasons = entries
      .filter((entry) => entry.event === 'session_refused')
      .map((entry) => entry.reason);
    expect(reasons).toEqual(['unknown_admin', 'past_maximum_lifetime', 'expired', 'revoked']);
  });

  it('writes no refusal entry for a request with no credential at all', async () => {
    await seedUser();
    const { app, entries } = createSessionApp();

    await request(app).get(STAND_IN_PATH).expect(401);
    await request(app).get(ME_PATH).expect(401);
    await renew(app, {}).expect(401);

    expect(entries.filter((entry) => entry.event === 'session_refused')).toEqual([]);
  });

  it('logs the request outcome of a refusal by its code, at info level', async () => {
    await seedUser();
    const { app, entries } = createSessionApp();

    await request(app).get(STAND_IN_PATH).expect(401);

    const failed = entries.find((entry) => entry.event === 'request_failed');
    expect(failed).toMatchObject({ level: 'info', code: 'UNAUTHENTICATED', status: 401 });
  });

  it('never writes a credential, a secret, a cookie, a password, a hash, or the email', async () => {
    await seedUser();
    const { app, clock, output } = createSessionApp({
      renewalLimit: { max: 4, windowSeconds: 60 },
    });
    const credentials = await issueSession(clock.now());
    const other = await issueSession(clock.now(), clock.now(), OTHER_SECRETS);

    await asAdmin(app, ME_PATH, credentials).expect(200);
    await asAdmin(app, STAND_IN_PATH, other).expect(401);
    await asAdmin(app, STAND_IN_PATH, {
      ...credentials,
      access: tamper(credentials.access),
    }).expect(401);
    await renew(app, { renewal: credentials.renewal }).expect(204);
    await renew(app, { renewal: tamper(credentials.renewal) }).expect(401);
    await renew(app, { renewal: credentials.renewal }, 'https://evil.example').expect(403);
    await renew(app, { renewal: credentials.renewal }).expect(204);
    await renew(app, { renewal: credentials.renewal }).expect(429);

    const log = output();
    for (const secret of [
      credentials.access,
      credentials.renewal,
      other.access,
      other.renewal,
      tamper(credentials.access),
      tamper(credentials.renewal),
      SESSION.accessTokenSecret,
      SESSION.refreshTokenSecret,
      OTHER_SECRETS.accessTokenSecret,
      OTHER_SECRETS.refreshTokenSecret,
      'access_credential=',
      'renewal_credential=',
      PASSWORD,
      passwordHash,
      EMAIL,
      'evil.example',
    ]) {
      expect(log).not.toContain(secret);
    }
  });

  it('never puts a credential, a secret, or a cookie into any refusal body or header', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());
    const responses = [
      await request(app).get(STAND_IN_PATH),
      await asAdmin(app, STAND_IN_PATH, { ...credentials, access: tamper(credentials.access) }),
      await renew(app, { renewal: tamper(credentials.renewal) }),
      await renew(app, { renewal: credentials.renewal }, 'https://evil.example'),
    ];

    for (const response of responses) {
      const text = JSON.stringify(response.body) + JSON.stringify(response.headers);
      for (const secret of [
        credentials.access,
        credentials.renewal,
        SESSION.accessTokenSecret,
        SESSION.refreshTokenSecret,
        PASSWORD,
        '$argon2',
        EMAIL,
      ]) {
        expect(text).not.toContain(secret);
      }
    }
  });
});

describe('contract responses', () => {
  it('answers each contract error with the exact code, message, and request identifier, and no other field', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());
    const expired = await issueSession(new Date(clock.now().getTime() - HOUR * 3 * 1000));

    const cases: [request.Response, number, string][] = [
      [await request(app).get(ME_PATH), 401, 'UNAUTHENTICATED'],
      [await asAdmin(app, ME_PATH, expired), 401, 'SESSION_EXPIRED'],
      [await renew(app, { renewal: expired.renewal }), 401, 'SESSION_EXPIRED'],
      [
        await renew(app, { renewal: credentials.renewal }, 'https://evil.example'),
        403,
        'FORBIDDEN',
      ],
    ];

    for (const [response, status, code] of cases) {
      expect(response.status).toBe(status);
      expect(Object.keys(response.body)).toEqual(['error']);
      expect(Object.keys(response.body.error).sort()).toEqual(['code', 'message', 'requestId']);
      expect(response.body.error.code).toBe(code);
      expect(response.body.error.requestId).toMatch(/^req_[0-9a-f]+$/);
      expect(response.headers['content-type']).toMatch(/application\/json/);
    }
  });

  it('answers AUTH-02 with 204 and an empty body, as the endpoint catalog says', async () => {
    await seedUser();
    const { app, clock } = createSessionApp();
    const credentials = await issueSession(clock.now());

    const response = await renew(app, { renewal: credentials.renewal }).expect(204);

    expect(response.text).toBe('');
    expect(response.headers['content-type']).toBeUndefined();
  });
});
