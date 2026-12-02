import type { CookieOptions, Response } from 'express';
import { API_BASE_PATH, RENEWAL_PATH } from '#route-groups';

/**
 * Cookie helpers for the two session credentials (TD-016, ADR-11, ARCHITECTURE_DESIGN.md
 * Section 9.1). They set and clear the cookies and do nothing else: they do not create, read, or
 * check a credential, and they log nothing.
 *
 * Every cookie is written from one place (`attributesFor`), so no attribute can differ between
 * the two cookies, or between setting and clearing:
 *
 * - `HttpOnly`: scripts cannot read it.
 * - `Secure`: sent only over encrypted connections. It is always set, in every environment, and
 *   is not a setting: a switch that turns it off could be left off by mistake in production.
 *   Local development over plain http is covered in the README ("Session cookies in local
 *   development").
 * - `SameSite=Strict`: not sent with any cross-site request (ADR-12).
 * - No `Domain`: the cookie belongs to the exact host that set it, and no subdomain receives it.
 * - `Path`: the access cookie goes to the API, so the admin and session addresses receive it. The
 *   renewal cookie goes to the renewal address only, so it is not sent with any other request.
 * - `Max-Age`: the credential's own remaining life, so the browser forgets the cookie when the
 *   credential would stop working anyway.
 */

export const ACCESS_COOKIE_NAME = 'access_credential';
export const RENEWAL_COOKIE_NAME = 'renewal_credential';

/** The address prefix that receives the access cookie. */
export const ACCESS_COOKIE_PATH = API_BASE_PATH;
/** The one address that receives the renewal cookie. */
export const RENEWAL_COOKIE_PATH = RENEWAL_PATH;

/** A credential to place in a cookie: its value, and the moment it stops working. */
export interface CookieCredential {
  readonly value: string;
  readonly expiresAt: Date;
}

type CookieKind = { readonly name: string; readonly path: string };

const ACCESS: CookieKind = { name: ACCESS_COOKIE_NAME, path: ACCESS_COOKIE_PATH };
const RENEWAL: CookieKind = { name: RENEWAL_COOKIE_NAME, path: RENEWAL_COOKIE_PATH };

/** The attributes shared by setting and clearing. Clearing only works when they all match. */
function attributesFor(path: string): CookieOptions {
  return { httpOnly: true, secure: true, sameSite: 'strict', path };
}

function set(response: Response, kind: CookieKind, credential: CookieCredential, now: Date): void {
  const remainingMs = Math.max(0, credential.expiresAt.getTime() - now.getTime());
  response.cookie(kind.name, credential.value, {
    ...attributesFor(kind.path),
    maxAge: remainingMs,
  });
}

function clear(response: Response, kind: CookieKind): void {
  response.clearCookie(kind.name, attributesFor(kind.path));
}

/** Sets the access cookie. `now` is passed in so that the cookie's life follows the credential's. */
export function setAccessCookie(response: Response, credential: CookieCredential, now: Date): void {
  set(response, ACCESS, credential, now);
}

/** Sets the renewal cookie, limited to the renewal address. */
export function setRenewalCookie(
  response: Response,
  credential: CookieCredential,
  now: Date,
): void {
  set(response, RENEWAL, credential, now);
}

/** Clears the access cookie, with the same path and flags it was set with. */
export function clearAccessCookie(response: Response): void {
  clear(response, ACCESS);
}

/** Clears the renewal cookie, with the same path and flags it was set with. */
export function clearRenewalCookie(response: Response): void {
  clear(response, RENEWAL);
}

/** Both cookies at once, which is what sign-in and renewal do. */
export function setSessionCookies(
  response: Response,
  credentials: { readonly access: CookieCredential; readonly renewal: CookieCredential },
  now: Date,
): void {
  setAccessCookie(response, credentials.access, now);
  setRenewalCookie(response, credentials.renewal, now);
}

/** Both cookies at once, which is what sign-out does. */
export function clearSessionCookies(response: Response): void {
  clearAccessCookie(response);
  clearRenewalCookie(response);
}
