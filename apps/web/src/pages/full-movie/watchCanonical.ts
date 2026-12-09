import { stripTrailingSlashPath } from "../../utils/urlPath.ts";

const TRACKING_KEYS = new Set([
  "gclid",
  "gbraid",
  "wbraid",
  "gad_source",
  "gad_campaignid",
  "gclsrc",
  "dclid",
  "fbclid",
  "msclkid",
  "ttclid",
  "twclid",
  "li_fat_id",
  "mc_cid",
  "mc_eid",
  "igshid",
  "igsh",
  "_ga",
  "_gl",
  "yclid",
  "srsltid",
]);

function isTrackingKey(key: string): boolean {
  const name = key.toLowerCase();
  if (name.startsWith("utm_")) return true;
  return TRACKING_KEYS.has(name);
}

const WATCHABLE_TYPES = new Set(["movie", "tv"]);

function canonicalOrigin(origin: string): string {
  const base = origin.replace(/\/+$/, "");
  try {
    const url = new URL(base);
    const host = url.hostname.toLowerCase();
    if (host === "flashmovies.xyz" || host === "www.flashmovies.xyz") {
      return "https://flashmovies.xyz";
    }
    return `${url.protocol}//${url.host}`;
  } catch {
    return base || "https://flashmovies.xyz";
  }
}

/**
 * Watch pages are noindex near-duplicates of /movie-info. The canonical is the
 * indexable title URL (`type` then `id`) so Google does not treat the player
 * URL as the preferred copy. Invalid watch URLs stay on /full-movie.
 */
export function canonicalWatchUrl(
  origin: string,
  pathname: string,
  search: string,
): string {
  const base = canonicalOrigin(origin);
  const rawPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const path = stripTrailingSlashPath(rawPath);
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  const type = params.get("type");
  const id = params.get("id");
  if (type && WATCHABLE_TYPES.has(type) && id && /^\d+$/.test(id)) {
    return `${base}/movie-info?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}`;
  }
  const kept = new URLSearchParams();
  for (const [key, value] of params.entries()) {
    if (isTrackingKey(key)) continue;
    kept.append(key, value);
  }
  const qs = kept.toString();
  return qs ? `${base}${path}?${qs}` : `${base}${path}`;
}
