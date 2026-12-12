/**
 * Whether a request path is the prefix itself or lies under it, such as `/api/v1/admin` and
 * `/api/v1/admin/settings` for the prefix `/api/v1/admin`, but not `/api/v1/administrators`.
 *
 * The match ignores case, because routing ignores case (Express and React Router both default to
 * it), so a request cannot reach an area while being treated as outside it. The prefix is written
 * without a trailing slash.
 */
export function isAtOrUnder(path: string, prefix: string): boolean {
  const lowerPath = path.toLowerCase();
  const lowerPrefix = prefix.toLowerCase();
  return lowerPath === lowerPrefix || lowerPath.startsWith(`${lowerPrefix}/`);
}
