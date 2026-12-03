import type { Response } from 'express';
import { createAuditLog } from '#utils/audit-log';
import type { Logger } from '#utils/logger';
import { getRequestContext } from '#utils/request-context';
import { sendItem } from '#utils/response';
import { setSessionCookies } from '#utils/session-cookies';
import { toSignedInUser } from './auth.mappers.js';
import type { SignInBody } from './auth.schema.js';
import type { AuthService } from './auth.service.js';

export interface AuthControllerDependencies {
  authService: Pick<AuthService, 'signIn'>;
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
  };
}

export type AuthController = ReturnType<typeof createAuthController>;
