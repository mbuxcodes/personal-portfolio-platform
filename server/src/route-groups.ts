import { Router, type RequestHandler } from 'express';

/**
 * The address space that belongs to the API, whatever its version. Web Delivery never answers an
 * address under it with the page shell (M6.2), so a future `/api/v2` is covered too.
 */
export const API_NAMESPACE_PATH = '/api';
/** The base path of every API route. Nothing else in the server spells it out. */
export const API_BASE_PATH = `${API_NAMESPACE_PATH}/v1`;
export const AUTH_GROUP_PATH = `${API_BASE_PATH}/auth`;
export const ADMIN_GROUP_PATH = `${API_BASE_PATH}/admin`;
/** The session-renewal route inside the auth group (AUTH-02): `POST /api/v1/auth/refresh`. */
export const RENEWAL_ROUTE = '/refresh';
/** The session-renewal address (AUTH-02). The renewal cookie is sent here and nowhere else. */
export const RENEWAL_PATH = `${AUTH_GROUP_PATH}${RENEWAL_ROUTE}`;

/**
 * The three route groups of ARCHITECTURE_DESIGN.md Sections 7.3 and 10. Modules attach their routes
 * to a group, and the group's protections are attached to the group, never to single routes.
 *
 * The auth group and the public group start empty. The admin group does not: it is created with its
 * protections already in place (see `createRouteGroups`).
 */
export interface RouteGroups {
  /** Sign-in, sign-out, and session endpoints: `/api/v1/auth`. */
  authRoutes: Router;
  /** Everything for the signed-in admin: `/api/v1/admin`. */
  adminRoutes: Router;
  /** Public reads and message submission: `/api/v1`. */
  publicRoutes: Router;
}

/** The two protections that every route of the admin group passes, in this order (Section 7.3). */
export interface AdminGroupProtections {
  /** Step 5: refuses a request that has no valid session (`UNAUTHENTICATED`, `SESSION_EXPIRED`). */
  sessionGuard: RequestHandler;
  /** Step 6: refuses a cross-site request that changes data (TD-030). */
  crossSiteCheck: RequestHandler;
}

/**
 * Creates the groups. **The admin group is default-deny** (ARCHITECTURE_DESIGN.md Section 10.2): its
 * router is created with the session check and then the cross-site check as its first two layers,
 * before any module can attach a route. A route that a module adds to the group later is therefore
 * behind both checks without anything being attached to it, and a module has no way to add a route
 * ahead of them. The checks run for every method and every address under the group, including
 * addresses that match no route, so an unknown admin address answers like a protected one.
 *
 * The session check comes first: a request without a valid session is refused before its origin is
 * looked at (Section 7.3, steps 5 and 6).
 */
export function createRouteGroups({
  sessionGuard,
  crossSiteCheck,
}: AdminGroupProtections): RouteGroups {
  const adminRoutes = Router();
  adminRoutes.use(sessionGuard, crossSiteCheck);

  return { authRoutes: Router(), adminRoutes, publicRoutes: Router() };
}
