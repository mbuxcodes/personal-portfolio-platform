import { createHash } from 'node:crypto';
import type { Response } from 'express';

/**
 * The caching rule of every public API read (TD-037, `API_DESIGN.md` Section 8.9, BR-006): the
 * response may be kept, but it must be revalidated before every reuse, and it carries a validator
 * so an unchanged answer is confirmed with `304` and no body.
 *
 * - `Cache-Control: no-cache` means "store it, but ask first". It is not `no-store`: the visitor's
 *   browser may keep the body, and is never allowed to show it without asking. A change is
 *   therefore visible on the next load, and nothing is cached by time.
 * - `ETag` is the validator. It is made from the response body that is about to be sent, so it
 *   changes exactly when what the visitor would see changes, and it needs no extra database read.
 *   It is weak (`W/`) because the body can be sent compressed or not, and a weak validator is
 *   compared by meaning (RFC 9110 Section 8.8.1).
 * - The server reads and maps the data before it compares anything. A `304` therefore still
 *   exercises the database, which is what the availability check of TD-042 needs from PUB-SET-01.
 */
export const PUBLIC_CACHE_CONTROL = 'no-cache';

/** The validator of a body: a weak entity tag made from a SHA-256 digest of its JSON text. */
export function validatorOf(body: unknown): string {
  const digest = createHash('sha256').update(JSON.stringify(body)).digest('base64url');
  return `W/"${digest}"`;
}

/**
 * Sends one public resource: `200` with `{ data }`, the revalidation rule, and the validator. When
 * the request already holds this exact version (`If-None-Match`), Express answers `304` with no
 * body, because the validator is set before the body is sent.
 */
export function sendRevalidatedItem<Data>(response: Response, data: Data): void {
  sendRevalidated(response, { data });
}

/**
 * Sends one public list that is returned in full: `{ data, meta: { totalItems } }`, with the same
 * rule and validator. The total is given, not counted, as in `sendList`.
 */
export function sendRevalidatedList<Item>(
  response: Response,
  items: readonly Item[],
  totalItems: number,
): void {
  sendRevalidated(response, { data: items, meta: { totalItems } });
}

function sendRevalidated(response: Response, body: object): void {
  response.setHeader('Cache-Control', PUBLIC_CACHE_CONTROL);
  response.setHeader('ETag', validatorOf(body));
  response.status(200).json(body);
}
