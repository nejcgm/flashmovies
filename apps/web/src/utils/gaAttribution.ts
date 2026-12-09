/**
 * Landing attribution for the first page_view of a GA session.
 * Values are host and path only: no query string, no hash, no PII.
 */

/** GA's default session timeout is 30 minutes. Renew strictly after this. */
export const GA_SESSION_IDLE_MS = 29 * 60 * 1000;

/** Keep-alive checks on scroll and similar events run at most this often. */
export const GA_ACTIVITY_THROTTLE_MS = 10_000;

export type SessionActivityEffect = "renew" | "refresh" | "ignore";

export const FIRST_TOUCH_STORAGE_KEY = "fm_first_touch";

const HEADLESS_UA = /HeadlessChrome|Prerender|Lighthouse/i;

const SELF_HOSTS = new Set(["flashmovies.xyz", "www.flashmovies.xyz"]);

/** Checkout return traffic. The referrer is Stripe, not an external source. */
const STRIPE_CHECKOUT_HOSTS = new Set([
  "checkout.stripe.com",
  "pay.stripe.com",
  "billing.stripe.com",
]);

/**
 * Checked in this order. Parenthetical tokens are the UA markers.
 * Generic Android `wv` is last so a named in-app browser wins.
 */
const IN_APP_RULES: ReadonlyArray<readonly [string, RegExp]> = [
  ["facebook", /FBAN|FBAV/i],
  ["instagram", /Instagram/i],
  ["tiktok", /musical_ly|BytedanceWebview/i],
  ["telegram", /Telegram/i],
  ["whatsapp", /WhatsApp/i],
  ["snapchat", /Snapchat/i],
  ["line", /Line\//i],
  ["twitter", /Twitter/i],
  ["discord", /Discord/i],
  ["reddit", /Reddit/i],
  ["linkedin", /LinkedIn/i],
  ["pinterest", /Pinterest/i],
  ["wechat", /MicroMessenger|WeChat/i],
  ["webview", /(?:^|[^\w])wv(?:[^\w]|$)/i],
];

export interface LandingParams {
  raw_referrer: string;
  referrer_host: string;
  landing_path: string;
  in_app_browser: string;
  utm_present: boolean;
}

export interface FirstTouch {
  first_referrer_host: string;
  first_landing_path: string;
  first_seen: string;
}

export interface FirstTouchStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function isHeadlessAnalyticsClient(
  nav: { webdriver?: boolean; userAgent?: string } | null | undefined,
): boolean {
  if (!nav) return false;
  if (nav.webdriver === true) return true;
  return HEADLESS_UA.test(nav.userAgent || "");
}

export function isNonExternalReferrerHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return SELF_HOSTS.has(host) || STRIPE_CHECKOUT_HOSTS.has(host);
}

export function detectInAppBrowser(userAgent: string | null | undefined): string {
  const ua = userAgent || "";
  for (const [name, pattern] of IN_APP_RULES) {
    if (pattern.test(ua)) return name;
  }
  return "none";
}

export function hasUtmParams(search: string | null | undefined): boolean {
  const raw = search || "";
  const query = raw.startsWith("?") ? raw.slice(1) : raw;
  const hash = query.indexOf("#");
  const withoutHash = hash >= 0 ? query.slice(0, hash) : query;
  if (!withoutHash) return false;
  const params = new URLSearchParams(withoutHash);
  for (const key of params.keys()) {
    if (key.toLowerCase().startsWith("utm_")) return true;
  }
  return false;
}

/** Origin + path, no query or hash. Empty when missing or not an external referrer. */
export function describeExternalReferrer(referrer: string | null | undefined): {
  raw_referrer: string;
  referrer_host: string;
} {
  const value = (referrer || "").trim();
  if (!value) return { raw_referrer: "", referrer_host: "" };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { raw_referrer: "", referrer_host: "" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { raw_referrer: "", referrer_host: "" };
  }
  if (isNonExternalReferrerHost(url.hostname)) {
    return { raw_referrer: "", referrer_host: "" };
  }
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const raw = `${url.origin}${path === "/" ? "/" : path}`.slice(0, 100);
  return { raw_referrer: raw, referrer_host: url.hostname.toLowerCase() };
}

export function buildLandingParams(input: {
  referrer: string | null | undefined;
  landingPath: string;
  search: string | null | undefined;
  userAgent: string | null | undefined;
}): LandingParams {
  const referrer = describeExternalReferrer(input.referrer);
  return {
    raw_referrer: referrer.raw_referrer,
    referrer_host: referrer.referrer_host,
    landing_path: input.landingPath || "/",
    in_app_browser: detectInAppBrowser(input.userAgent),
    utm_present: hasUtmParams(input.search),
  };
}

export function shouldRenewGaSession(
  now: number,
  lastHit: number,
  idleMs: number = GA_SESSION_IDLE_MS,
): boolean {
  if (!lastHit || lastHit <= 0) return false;
  return now - lastHit > idleMs;
}

/**
 * Activity can trigger a renewal page_view after the gap since the last
 * real GA hit (not since the last scroll or click) is past the idle limit.
 * "refresh" only throttles these local checks — callers must not treat it
 * as a hit, or a scrolling user would pass GA's 30-minute session timeout
 * with no collect and the next event would start a session with no landing
 * page. An already-expired session is not throttled.
 */
export function sessionActivityEffect(
  now: number,
  lastHit: number,
  lastCheck: number,
  idleMs: number = GA_SESSION_IDLE_MS,
  throttleMs: number = GA_ACTIVITY_THROTTLE_MS,
): SessionActivityEffect {
  if (shouldRenewGaSession(now, lastHit, idleMs)) return "renew";
  if (!lastHit || lastHit <= 0) return "ignore";
  if (lastCheck > 0 && now - lastCheck < throttleMs) return "ignore";
  return "refresh";
}

function isFirstTouch(value: unknown): value is FirstTouch {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<FirstTouch>;
  return (
    typeof record.first_referrer_host === "string" &&
    typeof record.first_landing_path === "string" &&
    typeof record.first_seen === "string" &&
    record.first_seen.length > 0
  );
}

/**
 * Read the browser's first-touch record, or write it once.
 * Later sessions keep the original host, path, and date.
 */
export function loadOrCreateFirstTouch(
  storage: FirstTouchStorage | null,
  landing: { referrer_host: string; landing_path: string },
  today: string,
): FirstTouch {
  if (storage) {
    try {
      const raw = storage.getItem(FIRST_TOUCH_STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isFirstTouch(parsed)) return parsed;
      }
    } catch {
      // Unreadable storage falls through to a fresh record.
    }
  }

  const created: FirstTouch = {
    first_referrer_host: landing.referrer_host,
    first_landing_path: landing.landing_path,
    first_seen: today,
  };

  if (storage) {
    try {
      storage.setItem(FIRST_TOUCH_STORAGE_KEY, JSON.stringify(created));
    } catch {
      // Private mode can reject writes. The in-memory record is still returned.
    }
  }
  return created;
}
