/**
 * Drop one or more trailing slashes. Root stays "/".
 * Case is unchanged; callers decide what to do with the query string.
 */
export function stripTrailingSlashPath(pathname: string): string {
  if (!pathname || pathname === "/") return pathname || "/";
  const stripped = pathname.replace(/\/+$/, "");
  return stripped === "" ? "/" : stripped;
}

/** Address to show instead of a trailing-slash URL, or null when already clean. */
export function nextBrowserUrl(location: {
  pathname: string;
  search: string;
  hash: string;
}): string | null {
  const nextPath = stripTrailingSlashPath(location.pathname);
  if (nextPath === location.pathname) return null;
  return `${nextPath}${location.search}${location.hash}`;
}

/**
 * Rewrite a slashed address before the SPA's first render so the first
 * page_view and the canonical URL see the slash-free path. Query and hash
 * are kept.
 */
export function normalizeInitialBrowserPath(
  location: { pathname: string; search: string; hash: string } = window.location,
  history: {
    state: unknown;
    replaceState: (data: unknown, unused: string, url?: string | null) => void;
  } = window.history,
): boolean {
  const next = nextBrowserUrl(location);
  if (next == null) return false;
  history.replaceState(history.state, "", next);
  return true;
}
