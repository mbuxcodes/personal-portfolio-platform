import type { RequestHandler } from 'express';
import type { RouteProtections } from '#middleware/pipeline';
import { getValidated, validateRequest } from '#middleware/validate-request';
import { createAuthController, type AuthControllerDependencies } from './auth.controller.js';
import { signInSchemas } from './auth.schema.js';
import type { RouteGroups } from '../../route-groups.js';

/** The path of AUTH-01 inside the auth group: `POST /api/v1/auth/login`. */
export const SIGN_IN_ROUTE = '/login';

/** A response that sets credentials, or refuses to, is never stored by a browser or a proxy. */
const noStore: RequestHandler = (_request, response, next) => {
  response.setHeader('Cache-Control', 'no-store');
  next();
};

/**
 * Attaches the endpoints of the auth group (API_DESIGN.md Section 5). At M5.2 that is AUTH-01
 * only. The order on the route is the order of the pipeline: the strict sign-in limit of TD-027
 * counts every attempt, including one that fails validation, then the body is validated, then the
 * controller runs. The cross-site check is not attached: sign-in is public, the contract gives it
 * no `403`, and the credentials it sets are `SameSite=Strict`.
 */
export function registerAuthRoutes(
  { authRoutes }: Pick<RouteGroups, 'authRoutes'>,
  { rateLimiters }: Pick<RouteProtections, 'rateLimiters'>,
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
}
