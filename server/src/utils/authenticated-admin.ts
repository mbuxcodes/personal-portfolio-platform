import type { Response } from 'express';
import { UnauthenticatedError } from '#utils/application-error';

/** The signed-in Admin, as the session guard hands it to the rest of the request. */
export interface AuthenticatedAdmin {
  readonly _id: { toString(): string };
  readonly email: string;
}

const LOCALS_KEY = 'authenticatedAdmin';

/**
 * Called by the session guard, once it has accepted the request's session, and by nothing else.
 * `response.locals` belongs to the server, so no client input can reach this value.
 */
export function setAuthenticatedAdmin(response: Response, admin: AuthenticatedAdmin): void {
  response.locals[LOCALS_KEY] = admin;
}

/**
 * The Admin whose session the guard accepted. A controller that needs the Admin calls this, and a
 * route that was wired without the guard fails closed: it answers `UNAUTHENTICATED` and does not
 * run, instead of reading a missing value.
 *
 * @throws UnauthenticatedError when no guard accepted this request.
 */
export function requireAuthenticatedAdmin(response: Response): AuthenticatedAdmin {
  const admin = response.locals[LOCALS_KEY] as AuthenticatedAdmin | undefined;
  if (admin === undefined) throw new UnauthenticatedError();
  return admin;
}
