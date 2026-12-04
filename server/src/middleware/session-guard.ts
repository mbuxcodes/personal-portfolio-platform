import type { RequestHandler } from 'express';
import type { AuthService } from '#modules/auth/auth.service';
import { createAuditLog } from '#utils/audit-log';
import { setAuthenticatedAdmin } from '#utils/authenticated-admin';
import type { Logger } from '#utils/logger';
import { getRequestContext } from '#utils/request-context';
import { readAccessCookie } from '#utils/session-cookies';

export interface SessionGuardOptions {
  /** Decides whether the credential is a valid session. This file holds no rule of its own. */
  authService: Pick<AuthService, 'authenticateSession'>;
  /** Used for security entries when a request has no logger of its own. */
  logger: Logger;
}

/**
 * Step 5 of the request pipeline (ARCHITECTURE_DESIGN.md Section 7.3): the session guard.
 *
 * It is attached to the admin route group when the group is created (`createRouteGroups`), and
 * never to single routes, so a route that is added to the group later is protected without anyone
 * remembering to do it (default deny, Section 10.2). A route outside the admin group that needs a
 * signed-in Admin, such as the current-user endpoint, attaches this same guard.
 *
 * It reads the access cookie only, hands it to the authentication service, and either stores the
 * Admin for the controller (`requireAuthenticatedAdmin`) or passes the service's refusal on, which
 * the central error handler sends: `401 UNAUTHENTICATED` for no authentic credential, and
 * `401 SESSION_EXPIRED` for an authentic one that has ended. It sends nothing itself, so the
 * contract's error responses are written in one place only.
 *
 * It does not look at the renewal cookie. A request has no session unless it carries a valid
 * access credential, whatever else it carries.
 */
export function createSessionGuard({ authService, logger }: SessionGuardOptions): RequestHandler {
  return async (request, response, next) => {
    const auditLog = createAuditLog(getRequestContext(response)?.logger ?? logger);
    const admin = await authService.authenticateSession(readAccessCookie(request), auditLog);

    setAuthenticatedAdmin(response, admin);
    next();
  };
}
