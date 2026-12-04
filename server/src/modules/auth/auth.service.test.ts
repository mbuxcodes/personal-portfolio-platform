import { describe, expect, it, vi } from 'vitest';
import {
  InvalidCredentialsError,
  SessionExpiredError,
  SignInTemporarilyBlockedError,
  UnauthenticatedError,
  ValidationFailedError,
} from '#utils/application-error';
import { createAuditLog } from '#utils/audit-log';
import {
  isIssuedBeforeValidityMoment,
  issueAccessCredential,
  issueRenewalCredential,
  verifyAccessCredential,
  verifyRenewalCredential,
} from '#utils/session-credentials';
import { createAuthService, type AuthServiceDependencies } from './auth.service.js';
import { createMemoryLogger } from '../../../test/memory-logger.js';

const SESSION = {
  accessTokenSecret: 'test-access-secret-0123456789abcdef',
  refreshTokenSecret: 'test-refresh-secret-fedcba9876543210',
  accessTokenTtlSeconds: 900,
  inactivityLimitSeconds: 7200,
  maxLifetimeSeconds: 86_400,
};
const NOW = new Date('2026-12-02T10:00:00.500Z');
const USER = { _id: { toString: () => '000000000000000000000001' }, email: 'owner@example.com' };

function setup(authenticate: AuthServiceDependencies['userService']['authenticate']) {
  const memory = createMemoryLogger();
  const service = createAuthService({
    userService: {
      authenticate,
      findSessionUser: async () => null,
      endSessions: async () => undefined,
      changePassword: async () => NOW,
    },
    session: SESSION,
    now: () => NOW,
  });
  return { service, auditLog: createAuditLog(memory.logger), ...memory };
}

const credentials = { email: 'owner@example.com', password: 'a-password' };

describe('auth service: signIn', () => {
  it('passes the credentials and the request’s audit log to the user service', async () => {
    const authenticate = vi.fn(async () => USER);
    const { service, auditLog } = setup(authenticate);

    await service.signIn(credentials, auditLog);

    expect(authenticate).toHaveBeenCalledWith(credentials, auditLog);
  });

  it('issues both credentials for the Admin from one moment, and starts the session then', async () => {
    const { service, auditLog } = setup(async () => USER);

    const result = await service.signIn(credentials, auditLog);

    expect(result.issuedAt).toEqual(NOW);
    expect(result.user).toBe(USER);
    const access = await verifyAccessCredential(result.credentials.access.value, SESSION, NOW);
    const renewal = await verifyRenewalCredential(result.credentials.renewal.value, SESSION, NOW);
    expect(access.isValid && access.claims.adminId).toBe('000000000000000000000001');
    expect(renewal.isValid && renewal.claims.sessionStartedAt).toEqual(
      new Date('2026-12-02T10:00:00.000Z'),
    );
  });

  it('writes the success entry after the credentials exist, and only then', async () => {
    const { service, auditLog, events } = setup(async () => USER);

    await service.signIn(credentials, auditLog);

    expect(events()).toEqual(['sign_in_succeeded']);
  });

  it.each([new InvalidCredentialsError(), new SignInTemporarilyBlockedError(60)])(
    'issues nothing and logs no success when the user service refuses (%s)',
    async (refusal) => {
      const { service, auditLog, events } = setup(async () => {
        throw refusal;
      });

      await expect(service.signIn(credentials, auditLog)).rejects.toBe(refusal);

      expect(events()).toEqual([]);
    },
  );
});

// ---------------------------------------------------------------------------------------------
// M5.3: the session check and renewal, against a stand-in User service
// ---------------------------------------------------------------------------------------------

const ADMIN_ID = '000000000000000000000001';
const VALID_FROM = new Date('2026-12-01T00:00:00.000Z');

function setupSession(
  options: {
    now?: Date;
    /** The settings the service runs with, when they differ from the ones credentials were issued with. */
    session?: typeof SESSION;
    sessionUser?: { sessionsValidFrom: Date } | null;
    findSessionUser?: AuthServiceDependencies['userService']['findSessionUser'];
  } = {},
) {
  const memory = createMemoryLogger();
  const clock = { current: options.now ?? NOW };
  const findSessionUser = vi.fn(
    options.findSessionUser ??
      (async () =>
        options.sessionUser === null
          ? null
          : { ...USER, sessionsValidFrom: options.sessionUser?.sessionsValidFrom ?? VALID_FROM }),
  );
  const service = createAuthService({
    userService: {
      authenticate: async () => USER,
      findSessionUser,
      endSessions: async () => undefined,
      changePassword: async () => clock.current,
    },
    session: options.session ?? SESSION,
    now: () => clock.current,
  });
  return { service, findSessionUser, clock, auditLog: createAuditLog(memory.logger), ...memory };
}

const issue = async (at: Date, startedAt: Date = at) => ({
  access: (await issueAccessCredential({ adminId: ADMIN_ID, now: at }, SESSION)).value,
  renewal: (
    await issueRenewalCredential(
      { adminId: ADMIN_ID, now: at, sessionStartedAt: startedAt },
      SESSION,
    )
  ).value,
});

const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);

describe('auth service: authenticateSession', () => {
  it('returns the Admin for a valid credential, and nothing else about them', async () => {
    const { service, auditLog, findSessionUser } = setupSession();
    const { access } = await issue(NOW);

    const admin = await service.authenticateSession(access, auditLog);

    expect(admin).toEqual({ _id: USER._id, email: USER.email });
    expect(findSessionUser).toHaveBeenCalledWith(ADMIN_ID);
  });

  it('throws UNAUTHENTICATED for no credential, without reading the User or logging', async () => {
    const { service, auditLog, findSessionUser, events } = setupSession();

    await expect(service.authenticateSession(undefined, auditLog)).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );

    expect(findSessionUser).not.toHaveBeenCalled();
    expect(events()).toEqual([]);
  });

  it.each([
    ['a value that is not a credential', async () => 'not-a-credential'],
    ['a renewal credential', async () => (await issue(NOW)).renewal],
    [
      'a credential of another secret',
      async () =>
        (
          await issueAccessCredential(
            { adminId: ADMIN_ID, now: NOW },
            { ...SESSION, accessTokenSecret: 'a-different-access-secret-0123456789' },
          )
        ).value,
    ],
  ])(
    'throws UNAUTHENTICATED for %s, logs it as invalid, and does not read the User',
    async (_name, build) => {
      const { service, auditLog, findSessionUser, entries } = setupSession();

      await expect(service.authenticateSession(await build(), auditLog)).rejects.toBeInstanceOf(
        UnauthenticatedError,
      );

      expect(findSessionUser).not.toHaveBeenCalled();
      expect(entries[0]).toMatchObject({
        event: 'session_refused',
        kind: 'access',
        reason: 'invalid',
      });
    },
  );

  it('throws SESSION_EXPIRED for an expired credential, without reading the User', async () => {
    const { service, auditLog, findSessionUser, clock, entries } = setupSession();
    const { access } = await issue(NOW);
    clock.current = at(SESSION.accessTokenTtlSeconds);

    await expect(service.authenticateSession(access, auditLog)).rejects.toBeInstanceOf(
      SessionExpiredError,
    );

    expect(findSessionUser).not.toHaveBeenCalled();
    expect(entries[0]).toMatchObject({ reason: 'expired' });
  });

  it('throws SESSION_EXPIRED for a credential issued before the validity moment', async () => {
    const { service, auditLog, entries } = setupSession({
      sessionUser: { sessionsValidFrom: at(30) },
    });
    const { access } = await issue(NOW);

    await expect(service.authenticateSession(access, auditLog)).rejects.toBeInstanceOf(
      SessionExpiredError,
    );

    expect(entries[0]).toMatchObject({ reason: 'revoked' });
  });

  it('accepts a credential issued in the same second as the validity moment (M5.1 boundary)', async () => {
    const { service, auditLog } = setupSession({
      sessionUser: { sessionsValidFrom: new Date(NOW.getTime() + 400) },
    });
    const { access } = await issue(NOW);

    await expect(service.authenticateSession(access, auditLog)).resolves.toBeDefined();
  });

  it('throws SESSION_EXPIRED for a credential that names no Admin', async () => {
    const { service, auditLog, entries } = setupSession({ sessionUser: null });
    const { access } = await issue(NOW);

    await expect(service.authenticateSession(access, auditLog)).rejects.toBeInstanceOf(
      SessionExpiredError,
    );

    expect(entries[0]).toMatchObject({ level: 'warn', reason: 'unknown_admin' });
  });

  it('does not turn a failed User read into a refusal', async () => {
    const failure = new Error('database down');
    const { service, auditLog, events } = setupSession({
      findSessionUser: async () => {
        throw failure;
      },
    });
    const { access } = await issue(NOW);

    await expect(service.authenticateSession(access, auditLog)).rejects.toBe(failure);

    expect(events()).toEqual([]);
  });
});

describe('auth service: renew', () => {
  it('issues both credentials from one moment and keeps the session start', async () => {
    const started = new Date(NOW.getTime() - 3600 * 1000);
    const { service, auditLog, clock } = setupSession();
    const { renewal } = await issue(started);
    clock.current = at(0);

    const result = await service.renew(renewal, auditLog);

    expect(result.issuedAt).toEqual(new Date('2026-12-02T10:00:00.500Z'));
    const verifiedAt = new Date('2026-12-02T10:00:01.000Z');
    const access = await verifyAccessCredential(
      result.credentials.access.value,
      SESSION,
      verifiedAt,
    );
    const next = await verifyRenewalCredential(
      result.credentials.renewal.value,
      SESSION,
      verifiedAt,
    );
    expect(access.isValid && access.claims.adminId).toBe(ADMIN_ID);
    expect(next.isValid && next.claims.sessionStartedAt).toEqual(
      new Date('2026-12-02T09:00:00.000Z'),
    );
    expect(next.isValid && next.claims.issuedAt).toEqual(new Date('2026-12-02T10:00:00.000Z'));
  });

  it('writes the success entry once, and only after the credentials exist', async () => {
    const { service, auditLog, events } = setupSession();
    const { renewal } = await issue(NOW);

    await service.renew(renewal, auditLog);

    expect(events()).toEqual(['session_renewed']);
  });

  it('caps the new renewal credential at the end of the session', async () => {
    const wholeSecond = Math.floor(NOW.getTime() / 1000) * 1000;
    const started = new Date(wholeSecond - (SESSION.maxLifetimeSeconds - 600) * 1000);
    const { service, auditLog } = setupSession();
    const { renewal } = await issue(new Date(NOW.getTime() - 60_000), started);

    const result = await service.renew(renewal, auditLog);

    expect(result.credentials.renewal.expiresAt).toEqual(
      new Date(started.getTime() + SESSION.maxLifetimeSeconds * 1000),
    );
  });

  it.each([
    ['no credential', async () => undefined],
    ['an empty credential', async () => ''],
    ['a value that is not a credential', async () => 'x.y.z'],
    ['an access credential', async () => (await issue(NOW)).access],
  ])('throws SESSION_EXPIRED, and nothing else, for %s', async (_name, build) => {
    const { service, auditLog, events } = setupSession();

    await expect(service.renew(await build(), auditLog)).rejects.toBeInstanceOf(
      SessionExpiredError,
    );

    expect(events()).not.toContain('session_renewed');
  });

  it('throws SESSION_EXPIRED past the inactivity limit, and logs it as expired', async () => {
    const { service, auditLog, clock, entries, findSessionUser } = setupSession();
    const { renewal } = await issue(NOW);
    clock.current = at(SESSION.inactivityLimitSeconds);

    await expect(service.renew(renewal, auditLog)).rejects.toBeInstanceOf(SessionExpiredError);

    expect(findSessionUser).not.toHaveBeenCalled();
    expect(entries[0]).toMatchObject({ kind: 'renewal', reason: 'expired' });
  });

  it('throws SESSION_EXPIRED when the session is past the maximum duration', async () => {
    // The maximum was lowered after this credential was issued, so the credential has not expired.
    const { service, auditLog, clock, entries } = setupSession({
      session: { ...SESSION, maxLifetimeSeconds: 600 },
    });
    const { renewal } = await issue(NOW);
    clock.current = at(601);

    await expect(service.renew(renewal, auditLog)).rejects.toBeInstanceOf(SessionExpiredError);

    expect(entries[0]).toMatchObject({ reason: 'past_maximum_lifetime' });
  });

  it('throws SESSION_EXPIRED for a credential issued before the validity moment', async () => {
    const { service, auditLog, entries } = setupSession({
      sessionUser: { sessionsValidFrom: at(30) },
    });
    const { renewal } = await issue(NOW);

    await expect(service.renew(renewal, auditLog)).rejects.toBeInstanceOf(SessionExpiredError);

    expect(entries[0]).toMatchObject({ reason: 'revoked' });
  });

  it('throws SESSION_EXPIRED for a credential that names no Admin', async () => {
    const { service, auditLog, entries } = setupSession({ sessionUser: null });
    const { renewal } = await issue(NOW);

    await expect(service.renew(renewal, auditLog)).rejects.toBeInstanceOf(SessionExpiredError);

    expect(entries[0]).toMatchObject({ reason: 'unknown_admin' });
  });
});

// ---------------------------------------------------------------------------------------------
// M5.4: sign-out and password change, against a stand-in User service
// ---------------------------------------------------------------------------------------------

function setupEnding(
  options: {
    sessionUser?: { sessionsValidFrom: Date } | null;
    endSessions?: AuthServiceDependencies['userService']['endSessions'];
    changePassword?: AuthServiceDependencies['userService']['changePassword'];
  } = {},
) {
  const memory = createMemoryLogger();
  const endSessions = vi.fn(options.endSessions ?? (async () => undefined));
  const changePassword = vi.fn(
    options.changePassword ?? (async (_id, _change, when: Date) => when),
  );
  const service = createAuthService({
    userService: {
      authenticate: async () => USER,
      findSessionUser: async () =>
        options.sessionUser === null
          ? null
          : { ...USER, sessionsValidFrom: options.sessionUser?.sessionsValidFrom ?? VALID_FROM },
      endSessions,
      changePassword,
    },
    session: SESSION,
    now: () => NOW,
  });
  return {
    service,
    endSessions,
    changePassword,
    auditLog: createAuditLog(memory.logger),
    ...memory,
  };
}

describe('auth service: signOut', () => {
  it('does nothing and logs nothing for a request with no credential', async () => {
    const { service, endSessions, auditLog, events } = setupEnding();

    await expect(service.signOut(undefined, auditLog)).resolves.toBeUndefined();

    expect(endSessions).not.toHaveBeenCalled();
    expect(events()).toEqual([]);
  });

  it('ends the sessions at now for a credential that proves a session, and then logs sign_out', async () => {
    const { service, endSessions, auditLog, entries } = setupEnding();
    const { access } = await issue(NOW);

    await service.signOut(access, auditLog);

    expect(endSessions).toHaveBeenCalledExactlyOnceWith(NOW);
    expect(entries).toEqual([
      expect.objectContaining({ event: 'session_ended', level: 'info', reason: 'sign_out' }),
    ]);
  });

  it.each<[string, () => Promise<string>, string, string]>([
    ['a value that is not a credential', async () => 'not-a-credential', 'invalid', 'warn'],
    [
      'a renewal credential in place of an access credential',
      async () => (await issue(NOW)).renewal,
      'invalid',
      'warn',
    ],
    ['an expired credential', async () => (await issue(at(-3600))).access, 'expired', 'info'],
  ] as const)(
    'ends nothing for %s, and logs the refusal',
    async (_name, makeCredential, reason, level) => {
      const { service, endSessions, auditLog, entries } = setupEnding();

      await expect(service.signOut(await makeCredential(), auditLog)).resolves.toBeUndefined();

      expect(endSessions).not.toHaveBeenCalled();
      expect(entries).toEqual([
        expect.objectContaining({ event: 'session_refused', kind: 'access', reason, level }),
      ]);
    },
  );

  it('ends nothing for a credential issued before the validity moment, and logs it as revoked', async () => {
    const { service, endSessions, auditLog, entries } = setupEnding({
      sessionUser: { sessionsValidFrom: at(-10) },
    });
    const { access } = await issue(at(-60));

    await service.signOut(access, auditLog);

    expect(endSessions).not.toHaveBeenCalled();
    expect(entries).toEqual([
      expect.objectContaining({ event: 'session_refused', reason: 'revoked' }),
    ]);
  });

  it('ends nothing for an Admin that does not exist', async () => {
    const { service, endSessions, auditLog, entries } = setupEnding({ sessionUser: null });
    const { access } = await issue(NOW);

    await service.signOut(access, auditLog);

    expect(endSessions).not.toHaveBeenCalled();
    expect(entries).toEqual([
      expect.objectContaining({ event: 'session_refused', reason: 'unknown_admin', level: 'warn' }),
    ]);
  });

  it('lets a failure to end the sessions travel up, and does not log a sign-out that did not happen', async () => {
    const failure = new Error('connection lost');
    const { service, auditLog, events } = setupEnding({
      endSessions: async () => Promise.reject(failure),
    });
    const { access } = await issue(NOW);

    await expect(service.signOut(access, auditLog)).rejects.toBe(failure);

    expect(events()).toEqual([]);
  });
});

describe('auth service: changePassword', () => {
  const change = { currentPassword: 'current-password-1', newPassword: 'new-password-123' };

  it('hands the Admin, both passwords, the moment, and the request’s audit log to the User service', async () => {
    const { service, changePassword, auditLog } = setupEnding();

    await service.changePassword(ADMIN_ID, change, auditLog);

    expect(changePassword).toHaveBeenCalledExactlyOnceWith(ADMIN_ID, change, NOW, auditLog);
  });

  it('issues both credentials for the Admin from one moment, and starts a session of its own then', async () => {
    const { service, auditLog } = setupEnding();

    const result = await service.changePassword(ADMIN_ID, change, auditLog);

    expect(result.issuedAt).toEqual(NOW);
    const access = await verifyAccessCredential(result.credentials.access.value, SESSION, NOW);
    const renewal = await verifyRenewalCredential(result.credentials.renewal.value, SESSION, NOW);
    expect(access.isValid && access.claims.adminId).toBe(ADMIN_ID);
    expect(renewal.isValid && renewal.claims.adminId).toBe(ADMIN_ID);
    expect(renewal.isValid && renewal.claims.sessionStartedAt).toEqual(
      new Date('2026-12-02T10:00:00.000Z'),
    );
  });

  it('never issues credentials earlier than the stored validity moment, so they cannot be refused as issued before it', async () => {
    const stored = at(30);
    const { service, auditLog } = setupEnding({ changePassword: async () => stored });

    const result = await service.changePassword(ADMIN_ID, change, auditLog);

    expect(result.issuedAt).toEqual(stored);
    const access = await verifyAccessCredential(result.credentials.access.value, SESSION, stored);
    expect(access.isValid && access.claims.issuedAt).toEqual(new Date('2026-12-02T10:00:30.000Z'));
    expect(isIssuedBeforeValidityMoment(result.credentials.access.issuedAt, stored)).toBe(false);
    expect(isIssuedBeforeValidityMoment(result.credentials.renewal.issuedAt, stored)).toBe(false);
  });

  it('issues credentials at now when the stored moment is not later', async () => {
    const { service, auditLog } = setupEnding({ changePassword: async () => at(-30) });

    const result = await service.changePassword(ADMIN_ID, change, auditLog);

    expect(result.issuedAt).toEqual(NOW);
  });

  it('writes password_changed and session_ended (password_changed) after the credentials are issued', async () => {
    const { service, auditLog, entries } = setupEnding();

    await service.changePassword(ADMIN_ID, change, auditLog);

    expect(entries).toEqual([
      expect.objectContaining({ event: 'password_changed', level: 'info' }),
      expect.objectContaining({ event: 'session_ended', reason: 'password_changed' }),
    ]);
  });

  it('lets a refusal of the User service travel up unchanged, with no credential issued and nothing logged', async () => {
    const refusal = new ValidationFailedError([
      { field: 'currentPassword', code: 'INCORRECT', message: 'm' },
    ]);
    const { service, auditLog, events } = setupEnding({
      changePassword: async () => Promise.reject(refusal),
    });

    await expect(service.changePassword(ADMIN_ID, change, auditLog)).rejects.toBe(refusal);

    expect(events()).toEqual([]);
  });
});
