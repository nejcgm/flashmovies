/** Canonical query order: type then id. Matches the sitemap and prerender canonical. */
export function titleQuery(
  type: string | number | null | undefined,
  id: string | number | null | undefined,
): string {
  return `type=${encodeURIComponent(String(type ?? ""))}&id=${encodeURIComponent(String(id ?? ""))}`;
}

export function movieInfoPath(
  type: string | number | null | undefined,
  id: string | number | null | undefined,
): string {
  return `/movie-info?${titleQuery(type, id)}`;
}

export function fullMoviePath(
  type: string | number | null | undefined,
  id: string | number | null | undefined,
): string {
  return `/full-movie?${titleQuery(type, id)}`;
}

export function movieInfoUrl(
  type: string | number | null | undefined,
  id: string | number | null | undefined,
): string {
  return `https://flashmovies.xyz${movieInfoPath(type, id)}`;
}
