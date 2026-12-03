import { describe, expect, it, vi } from 'vitest';
import { InvalidCredentialsError, SignInTemporarilyBlockedError } from '#utils/application-error';
import { createAuditLog } from '#utils/audit-log';
import { verifyAccessCredential, verifyRenewalCredential } from '#utils/session-credentials';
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
    userService: { authenticate },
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
