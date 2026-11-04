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

/**
 * Canonical for the watch page: origin + slash-free path + non-tracking query.
 * `type` and `id` stay. Campaign and click ids do not.
 */
export function canonicalWatchUrl(
  origin: string,
  pathname: string,
  search: string,
): string {
  const base = origin.replace(/\/+$/, "");
  const rawPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const path = stripTrailingSlashPath(rawPath);
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  const kept = new URLSearchParams();
  for (const [key, value] of params.entries()) {
    if (isTrackingKey(key)) continue;
    kept.append(key, value);
  }
  const qs = kept.toString();
  return qs ? `${base}${path}?${qs}` : `${base}${path}`;
}
