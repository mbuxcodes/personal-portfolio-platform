import { isAtOrUnder } from '#utils/path-prefix';

/**
 * The public address patterns for which the server answers with the page shell. This list
 * MIRRORS the client's public route table (`client/src/routing/public-route-table.ts`, M3.1).
 * The server cannot import it: the two areas share no code (ADR-21). When a public page is added
 * or changed, the client table, the client router, and this list change together (TD-036, risk
 * C-16). The comparison test between the two lists is a task of M13.1.
 *
 * `:name` matches exactly one non-empty path segment. Matching ignores case and one trailing
 * slash, as the client router does.
 */
export const PUBLIC_ROUTE_PATTERNS = [
  '/',
  '/about',
  '/skills',
  '/experience',
  '/education',
  '/certifications',
  '/projects',
  '/projects/:publicAddressName',
  '/blog',
  '/blog/:publicAddressName',
  '/contact',
] as const;

/**
 * The only address prefix of the admin area (the client's `ADMIN_BASE_PATH`). The client router
 * decides which admin address is a page and which is the not-found page. The server serves the
 * shell, with no-index, for the whole area.
 */
export const ADMIN_SHELL_PATH = '/admin';

/** What the shell is served for: a public page, the admin area, or an address that is neither. */
export type ClientArea = 'public' | 'admin' | 'unknown';

function segmentsOf(path: string): string[] {
  const withoutTrailingSlash = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
  return withoutTrailingSlash === '/' ? [] : withoutTrailingSlash.slice(1).split('/');
}

function matches(pattern: string, segments: readonly string[]): boolean {
  const patternSegments = segmentsOf(pattern);
  return (
    patternSegments.length === segments.length &&
    patternSegments.every((expected, index) => {
      const actual = segments[index] ?? '';
      return expected.startsWith(':')
        ? actual !== ''
        : expected.toLowerCase() === actual.toLowerCase();
    })
  );
}

/** Tells which part of the client an address belongs to. The address is a request path. */
export function classifyClientPath(path: string): ClientArea {
  if (isAtOrUnder(path, ADMIN_SHELL_PATH)) return 'admin';
  const segments = segmentsOf(path);
  return PUBLIC_ROUTE_PATTERNS.some((pattern) => matches(pattern, segments)) ? 'public' : 'unknown';
}
