import type { RequestHandler } from 'express';

/**
 * A session guard that lets every request through, for tests of something else that need an
 * application to exist: the pipeline's order, a rate limit, a header, the answer for an unknown
 * address. It stands where the real guard stands (step 5), so those tests keep their routes
 * reachable without building the authentication service.
 *
 * It is for tests only, and a test about sessions must never use it: those build the real guard
 * (`createSessionGuard`) around the real authentication service.
 */
export const allowAnySession: RequestHandler = (_request, _response, next) => {
  next();
};
