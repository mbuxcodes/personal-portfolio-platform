import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { createSessionGuard } from '#middleware/session-guard';
import type { AuditLog } from '#utils/audit-log';
import { SessionExpiredError, UnauthenticatedError } from '#utils/application-error';
import { requireAuthenticatedAdmin } from '#utils/authenticated-admin';
import { setRequestContext } from '#utils/request-context';
import { createMemoryLogger } from '../../test/memory-logger.js';

const ADMIN = { _id: { toString: () => '000000000000000000000001' }, email: 'owner@example.com' };

type Authenticate = (credential: string | undefined, auditLog: AuditLog) => Promise<typeof ADMIN>;

function setup(authenticateSession = vi.fn<Authenticate>(async () => ADMIN)) {
  const memory = createMemoryLogger();
  const guard = createSessionGuard({ authService: { authenticateSession }, logger: memory.logger });
  const response = { locals: {} } as unknown as Response;
  const next = vi.fn();
  const run = (cookies?: Record<string, unknown>) =>
    guard({ cookies } as unknown as Request, response, next);
  return { guard, response, next, run, authenticateSession, ...memory };
}

describe('session guard', () => {
  it('passes the access cookie, and only that, to the authentication service', async () => {
    const { run, authenticateSession } = setup();

    await run({ access_credential: 'access.value', renewal_credential: 'renewal.value' });

    expect(authenticateSession).toHaveBeenCalledWith('access.value', expect.anything());
  });

  it('passes nothing when there is no access cookie, even if a renewal cookie is present', async () => {
    const { run, authenticateSession } = setup();

    await run({ renewal_credential: 'renewal.value' });

    expect(authenticateSession).toHaveBeenCalledWith(undefined, expect.anything());
  });

  it('stores the Admin for the controller and continues, with no argument to next', async () => {
    const { run, response, next } = setup();

    await run({ access_credential: 'access.value' });

    expect(requireAuthenticatedAdmin(response)).toBe(ADMIN);
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith();
  });

  it.each([
    ['UNAUTHENTICATED', new UnauthenticatedError()],
    ['SESSION_EXPIRED', new SessionExpiredError()],
  ])('passes the service’s %s refusal on without sending anything itself', async (_code, error) => {
    const { run, response, next } = setup(vi.fn<Authenticate>(() => Promise.reject(error)));

    await expect(run({ access_credential: 'x' })).rejects.toBe(error);

    expect(next).not.toHaveBeenCalled();
    expect(() => requireAuthenticatedAdmin(response)).toThrow(UnauthenticatedError);
  });

  it('gives the service an audit log on the request’s own logger, so entries carry its identifier', async () => {
    const { run, response, logger, entries } = setup(
      vi.fn<Authenticate>(async (_credential, auditLog) => {
        auditLog.sessionRefused({ credential: 'access', reason: 'expired' });
        return ADMIN;
      }),
    );
    setRequestContext(response, {
      requestId: 'req_guard',
      logger: logger.child({ requestId: 'req_guard' }),
    });

    await run({ access_credential: 'x' });

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ event: 'session_refused', requestId: 'req_guard' });
  });

  it('falls back to its own logger when the request has none', async () => {
    const { run, entries } = setup(
      vi.fn<Authenticate>(async (_credential, auditLog) => {
        auditLog.sessionRefused({ credential: 'access', reason: 'expired' });
        return ADMIN;
      }),
    );

    await run({ access_credential: 'x' });

    expect(entries).toHaveLength(1);
    expect(entries[0]?.requestId).toBeUndefined();
  });
});
