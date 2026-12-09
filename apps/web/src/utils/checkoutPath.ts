/**
 * The checkout path: plans, login/register and the Stripe return.
 * Ads, the ad-redirect upsell and the auto install banner stay off it.
 */
const CHECKOUT_PREFIXES = ["/payments", "/auth"];

export function isCheckoutPath(pathname: string): boolean {
  return CHECKOUT_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/** Links and buttons that start or continue checkout from any page. */
export const CHECKOUT_CTA_SELECTOR =
  'a[href^="/payments/plans"], a[href^="/auth/"], [data-checkout-cta]';

interface ClosestTarget {
  closest?: (selector: string) => unknown;
}

/** A click that must never open an ad tab or the ad-redirect upsell. */
export function isAdFreeClick(pathname: string, target: unknown): boolean {
  if (isCheckoutPath(pathname)) return true;
  const el = target as ClosestTarget | null;
  if (!el || typeof el.closest !== "function") return false;
  return Boolean(el.closest(CHECKOUT_CTA_SELECTOR));
}

/**
 * Login URL after the session expired. Keeps where the user was
 * (e.g. `/payments/plans?autoCheckout=1&checkout_origin=login`) so login
 * returns there instead of the home page.
 */
export function expiredSessionLoginHref(pathname: string, search: string): string {
  if (!pathname.startsWith("/") || pathname.startsWith("//") || isAuthPath(pathname)) {
    return "/auth/login";
  }
  return `/auth/login?redirect=${encodeURIComponent(`${pathname}${search}`)}`;
}

function isAuthPath(pathname: string): boolean {
  return pathname === "/auth" || pathname.startsWith("/auth/");
}
