import type { Request, Response } from 'express';
import { createAuditLog } from '#utils/audit-log';
import type { Logger } from '#utils/logger';
import { getRequestContext } from '#utils/request-context';
import { requireAuthenticatedAdmin } from '#utils/authenticated-admin';
import { sendItem, sendNoContent } from '#utils/response';
import {
  clearSessionCookies,
  readAccessCookie,
  readRenewalCookie,
  setSessionCookies,
} from '#utils/session-cookies';
import { toSignedInUser } from './auth.mappers.js';
import type { ChangePasswordBody, SignInBody } from './auth.schema.js';
import type { AuthService } from './auth.service.js';

export interface AuthControllerDependencies {
  authService: Pick<AuthService, 'signIn' | 'renew' | 'signOut' | 'changePassword'>;
  /** Used for security entries when a request has no logger of its own. */
  logger: Logger;
}

/**
 * The controller of the auth group. It reads the validated input, calls one service operation,
 * chooses the response mapper, and sets the status. It holds no rule: what a wrong password means,
 * when a block starts, and what a credential contains are decided by the service and the session
 * modules.
 */
export function createAuthController({ authService, logger }: AuthControllerDependencies) {
  return {
    /**
     * AUTH-01. The credentials go to the cookies through the M5.1 helper only, so no value of a
     * credential is in the body, and the body carries the user's `id` and `email` and nothing else.
     * A failure is thrown by the service and leaves through the central error handler.
     */
    async signIn(response: Response, body: SignInBody): Promise<void> {
      const auditLog = createAuditLog(getRequestContext(response)?.logger ?? logger);
      const { user, credentials, issuedAt } = await authService.signIn(body, auditLog);

      setSessionCookies(response, credentials, issuedAt);
      sendItem(response, { user: toSignedInUser(user) });
    },

    /**
     * AUTH-02. Reads the renewal cookie, which the browser sends to this address only, and asks the
     * service to renew. The new credentials go to the cookies through the M5.1 helper, and the
     * answer is `204` with no body. A refusal is thrown by the service and leaves through the
     * central error handler, with no cookie written.
     */
    async renew(request: Request, response: Response): Promise<void> {
      const auditLog = createAuditLog(getRequestContext(response)?.logger ?? logger);
      const { credentials, issuedAt } = await authService.renew(
        readRenewalCookie(request),
        auditLog,
      );

      setSessionCookies(response, credentials, issuedAt);
      sendNoContent(response);
    },

    /**
     * AUTH-03. Asks the service to end the session the request proves, and then always clears both
     * cookies and answers `204` with no body, so the answer is the same with or without a session.
     * The cookies are cleared only after the service has finished: when ending the session fails,
     * the failure leaves through the central error handler and the Admin can try again.
     */
    async signOut(request: Request, response: Response): Promise<void> {
      const auditLog = createAuditLog(getRequestContext(response)?.logger ?? logger);
      await authService.signOut(readAccessCookie(request), auditLog);

      clearSessionCookies(response);
      sendNoContent(response);
    },

    /**
     * AUTH-05. The session guard has already accepted the request and stored the Admin. The new
     * credentials of the requesting session go to the cookies through the M5.1 helper, and the
     * answer is `204` with no body. A refusal is thrown by the service and leaves through the
     * central error handler, with no cookie written.
     */
    async changePassword(response: Response, body: ChangePasswordBody): Promise<void> {
      const auditLog = createAuditLog(getRequestContext(response)?.logger ?? logger);
      const admin = requireAuthenticatedAdmin(response);
      const { credentials, issuedAt } = await authService.changePassword(
        admin._id.toString(),
        body,
        auditLog,
      );

      setSessionCookies(response, credentials, issuedAt);
      sendNoContent(response);
    },

    /**
     * AUTH-04. The session guard has already accepted the request and stored the Admin, so this
     * reads nobody and checks nothing. The mapper names the two fields that may appear, so nothing
     * else about the Admin can reach the response.
     */
    currentUser(response: Response): void {
      sendItem(response, toSignedInUser(requireAuthenticatedAdmin(response)));
    },
  };
}

export type AuthController = ReturnType<typeof createAuthController>;
