import type { RequestHandler } from 'express';
import { isAtOrUnder } from '#utils/path-prefix';

export interface ApiResponseHeadersOptions {
  /** The address space of the API (`/api`). Every response under it is marked no-index. */
  apiPath: string;
  /** The groups whose responses are never stored: authentication and admin (TD-037). */
  noStorePaths: readonly string[];
}

/**
 * The headers that the API's responses carry whatever route answers them (TD-036, TD-037).
 *
 * - **`X-Robots-Tag: noindex`** on every response under the API address space, so search engines
 *   never index API addresses (FR-SEO, TD-036).
 * - **`Cache-Control: no-store`** on every response of the authentication and admin groups, so
 *   session data and admin data are never kept by a browser or a proxy (TD-037, API_DESIGN.md
 *   Section 8.9).
 *
 * The headers are set before the route runs, so they also reach the refusals that a route never
 * sees: a rate limit, an unknown address, a wrong method, a missing session, a failed validation.
 * An error answer from the admin group must not be stored either.
 *
 * Responses outside the API (the page shell and the client files) are not touched here. Their
 * rules belong to client delivery (`client-delivery.ts`).
 */
export function createApiResponseHeaders({
  apiPath,
  noStorePaths,
}: ApiResponseHeadersOptions): RequestHandler {
  return (request, response, next) => {
    if (isAtOrUnder(request.path, apiPath)) {
      response.setHeader('X-Robots-Tag', 'noindex');
      if (noStorePaths.some((path) => isAtOrUnder(request.path, path))) {
        response.setHeader('Cache-Control', 'no-store');
      }
    }
    next();
  };
}
