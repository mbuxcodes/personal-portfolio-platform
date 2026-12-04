import type { RequestHandler } from 'express';
import type { RouteProtections } from '#middleware/pipeline';
import { getValidated, validateRequest } from '#middleware/validate-request';
import { createAuthController, type AuthControllerDependencies } from './auth.controller.js';
import { changePasswordSchemas, signInSchemas } from './auth.schema.js';
import { RENEWAL_ROUTE, type RouteGroups } from '../../route-groups.js';

/** The path of AUTH-01 inside the auth group: `POST /api/v1/auth/login`. */
export const SIGN_IN_ROUTE = '/login';
/** The path of AUTH-04 inside the auth group: `GET /api/v1/auth/me`. */
export const CURRENT_USER_ROUTE = '/me';
/** The path of AUTH-03 inside the auth group: `POST /api/v1/auth/logout`. */
export const SIGN_OUT_ROUTE = '/logout';
/** The path of AUTH-05 inside the auth group: `PUT /api/v1/auth/password`. */
export const CHANGE_PASSWORD_ROUTE = '/password';

/** A response that sets credentials, or refuses to, is never stored by a browser or a proxy. */
const noStore: RequestHandler = (_request, response, next) => {
  response.setHeader('Cache-Control', 'no-store');
  next();
};

/**
 * Attaches the endpoints of the auth group (API_DESIGN.md Section 5): AUTH-01 (M5.2), AUTH-02 and
 * AUTH-04 (M5.3), and AUTH-03 and AUTH-05 (M5.4). The order on each route is the order of the pipeline (Section 7.3).
 *
 * The auth group has public routes next to protected ones, so unlike the admin group it cannot carry
 * the session check as a whole. Each route here attaches what it needs:
 *
 * - AUTH-01, sign-in: the strict sign-in limit of TD-027 counts every attempt, including one that
 *   fails validation, then the body is validated, then the controller runs. The cross-site check is
 *   not attached: sign-in is public, the contract gives it no `403`, and the credentials it sets are
 *   `SameSite=Strict`.
 * - AUTH-02, renewal: the renewal limit of TD-027, then the cross-site check (TD-030), because the
 *   request changes the session and is carried by a cookie. The renewal credential is checked by
 *   the service. The session guard is not attached: renewal exists for a session whose access
 *   credential has ended, and it uses the renewal credential only.
 * - AUTH-03, sign-out: the cross-site check (TD-030), because it changes the session and is carried
 *   by a cookie. The session guard is not attached: sign-out answers `204` with or without a
 *   session, and the service decides whether the credential proves one. The group limit counts it.
 * - AUTH-04, current user: the session guard, so the same decision as every admin route.
 * - AUTH-05, password change: the password limit of TD-027, which counts every request including
 *   refused ones, then the session guard, then the cross-site check (the order of Section 7.3, as
 *   in the admin group), then the body is validated, then the controller runs.
 *
 * Every response that sets credentials, or refuses to, is `no-store`.
 */
export function registerAuthRoutes(
  { authRoutes }: Pick<RouteGroups, 'authRoutes'>,
  {
    rateLimiters,
    crossSiteCheck,
    sessionGuard,
  }: Pick<RouteProtections, 'rateLimiters' | 'crossSiteCheck' | 'sessionGuard'>,
  dependencies: AuthControllerDependencies,
): void {
  const controller = createAuthController(dependencies);

  authRoutes.post(
    SIGN_IN_ROUTE,
    noStore,
    rateLimiters.signIn,
    validateRequest(signInSchemas),
    (_request, response) =>
      controller.signIn(response, getValidated<typeof signInSchemas>(response).body),
  );

  authRoutes.post(
    RENEWAL_ROUTE,
    noStore,
    rateLimiters.renewal,
    crossSiteCheck,
    (request, response) => controller.renew(request, response),
  );

  authRoutes.post(SIGN_OUT_ROUTE, noStore, crossSiteCheck, (request, response) =>
    controller.signOut(request, response),
  );

  authRoutes.put(
    CHANGE_PASSWORD_ROUTE,
    noStore,
    rateLimiters.password,
    sessionGuard,
    crossSiteCheck,
    validateRequest(changePasswordSchemas),
    (_request, response) =>
      controller.changePassword(
        response,
        getValidated<typeof changePasswordSchemas>(response).body,
      ),
  );

  authRoutes.get(CURRENT_USER_ROUTE, noStore, sessionGuard, (_request, response) =>
    controller.currentUser(response),
  );
}
