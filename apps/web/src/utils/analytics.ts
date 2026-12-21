import { PRO_PRICE } from "../config/proCheckoutPaths.ts";
import type {
  CheckoutSource,
  FunnelEventContext,
  PaywallLocation,
  PaywallReason,
  PlanCtaType,
  PlansAuthIntent,
} from "../interfaces/analytics/index.ts";

export const PRO_LIFETIME_ITEM = {
  item_id: "pro_lifetime",
  item_name: "Pro lifetime",
  price: PRO_PRICE,
  quantity: 1,
} as const;

const PURCHASE_STORAGE_PREFIX = "fm_ga_purchase:";
const MAX_CHECKOUT_ERROR_LENGTH = 80;

export interface PurchaseStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Stripe test-mode Checkout session ids. They are never real revenue. */
export const STRIPE_TEST_SESSION_PREFIX = "cs_test_";

export function isStripeTestSession(sessionId: string): boolean {
  return sessionId.startsWith(STRIPE_TEST_SESSION_PREFIX);
}

/** A live Stripe Checkout Session id. The API checks the same pattern. */
export const LIVE_CHECKOUT_SESSION_ID = /^cs_live_[A-Za-z0-9]+$/;

export function isLiveCheckoutSession(sessionId: string): boolean {
  return LIVE_CHECKOUT_SESSION_ID.test(sessionId);
}

export function purchaseStorageKey(sessionId: string): string {
  return `${PURCHASE_STORAGE_PREFIX}${sessionId}`;
}

function gtag(...args: unknown[]): boolean {
  if (
    typeof window !== "undefined" &&
    typeof (window as Window & { gtag?: (...a: unknown[]) => void }).gtag ===
      "function"
  ) {
    (window as Window & { gtag: (...a: unknown[]) => void }).gtag(...args);
    return true;
  }
  return false;
}

function browserPurchaseStorage(): PurchaseStorage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function trackPlansAuthIntent(intent: PlansAuthIntent) {
  gtag("event", "plans_auth_intent", {
    event_category: "monetisation",
    intent,
    page: "plans",
  });
}

export function trackBeginCheckout(planCode: string, source: CheckoutSource) {
  gtag("event", "begin_checkout", {
    event_category: "monetisation",
    event_label: planCode,
    checkout_source: source,
    currency: "USD",
    value: 6.99,
    items: [
      {
        item_id: planCode,
        item_name: "Pro Lifetime",
        item_category: "subscription",
        price: 6.99,
        quantity: 1,
      },
    ],
  });
}

export function trackViewItem() {
  gtag("event", "view_item", {
    currency: "USD",
    value: PRO_PRICE,
    items: [{ ...PRO_LIFETIME_ITEM }],
  });
}

export function trackSignUp(method: string) {
  gtag("event", "sign_up", {
    method,
  });
}

export function checkoutErrorDetails(err: unknown): {
  error_code: string;
  error_message: string;
} {
  const record =
    err !== null && typeof err === "object"
      ? (err as {
          code?: unknown;
          message?: unknown;
          response?: { status?: unknown };
        })
      : null;
  const status = record?.response?.status;
  const rawCode = typeof record?.code === "string" ? record.code : "";
  const errorCode =
    typeof status === "number" && Number.isFinite(status)
      ? `http_${status}`
      : /^[A-Za-z0-9_.:-]{1,40}$/.test(rawCode)
        ? rawCode
        : "checkout_failed";

  const rawMessage = typeof record?.message === "string" ? record.message : "";
  const cleaned = rawMessage
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]")
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/\s+/g, " ")
    .trim();
  const errorMessage = cleaned
    ? cleaned.length > MAX_CHECKOUT_ERROR_LENGTH
      ? `${cleaned.slice(0, MAX_CHECKOUT_ERROR_LENGTH - 3)}...`
      : cleaned
    : "Checkout could not be started";

  return { error_code: errorCode, error_message: errorMessage };
}

export function trackCheckoutError(errorCode: string, errorMessage: string) {
  gtag("event", "checkout_error", {
    error_code: errorCode,
    error_message: errorMessage,
  });
}

export function trackCheckoutRetry(planCode: string, source: CheckoutSource) {
  gtag("event", "checkout_retry", {
    event_category: "monetisation",
    event_label: planCode,
    checkout_source: source,
  });
}

export interface PurchaseTrackOptions {
  /** Called by gtag after the hit is handed to the transport. */
  eventCallback?: () => void;
  /** Amount the API read from the paid Stripe session. Defaults to PRO_PRICE. */
  value?: number | null;
  /** ISO currency from the paid Stripe session. Defaults to USD. */
  currency?: string | null;
}

/** Remembers a session the API said will never be reported from this browser. */
export function markPurchaseRecorded(
  sessionId: string,
  storage: PurchaseStorage | null = browserPurchaseStorage(),
): void {
  if (!sessionId || !storage) return;
  try {
    storage.setItem(purchaseStorageKey(sessionId), "1");
  } catch {
    // Storage blocked: the API claim still stops a second purchase.
  }
}

export function hasRecordedPurchase(
  sessionId: string,
  storage: PurchaseStorage | null = browserPurchaseStorage(),
): boolean {
  if (!sessionId || !storage) return false;
  try {
    return storage.getItem(purchaseStorageKey(sessionId)) === "1";
  } catch {
    return false;
  }
}

/**
 * Sends GA4 `purchase` once per Stripe session id.
 * `transport_type: beacon` is required: the plans page removes `session_id`
 * as soon as the hit is accepted, and that history update aborts an
 * in-flight `fetch` collect. `begin_checkout` is not affected because the
 * Stripe redirect waits on the checkout request.
 * Only live ids (`cs_live_` + letters/digits) are sent. Test-mode
 * sessions and placeholders are skipped and not stored. Callers send this
 * only after the API has verified the session is paid.
 */
export function trackPurchase(
  sessionId: string,
  storage: PurchaseStorage | null = browserPurchaseStorage(),
  options?: PurchaseTrackOptions,
): boolean {
  if (!sessionId || !isLiveCheckoutSession(sessionId)) return false;
  const key = purchaseStorageKey(sessionId);
  try {
    if (storage?.getItem(key)) return false;
  } catch {
    // Storage can throw in private mode. Still try to send once.
  }
  const value =
    typeof options?.value === "number" && Number.isFinite(options.value)
      ? options.value
      : PRO_PRICE;
  const currency = options?.currency?.toUpperCase() || "USD";
  const params: Record<string, unknown> = {
    transaction_id: sessionId,
    value,
    currency,
    items: [{ ...PRO_LIFETIME_ITEM, price: value }],
    transport_type: "beacon",
  };
  if (options?.eventCallback) params.event_callback = options.eventCallback;
  const sent = gtag("event", "purchase", params);
  if (!sent) return false;
  try {
    storage?.setItem(key, "1");
  } catch {
    // The hit was queued. A later visit may send it again if storage failed.
  }
  return true;
}

const PRO_PLAN_CODE = "pro_lifetime";

/** `page` param: a stable page type, not the full URL. */
export function paywallPageFromPath(pathname: string): string {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return "home";
  if (path === "/payments/plans") return "plans";
  if (path.startsWith("/auth/")) return "auth";
  const first = path.split("/")[1] ?? "";
  return first.replace(/[^a-z0-9]+/gi, "_").toLowerCase() || "other";
}

function isDevBuild(): boolean {
  try {
    return (import.meta as { env?: { DEV?: boolean } }).env?.DEV === true;
  } catch {
    return false;
  }
}

function currentContext(context?: FunnelEventContext): Required<FunnelEventContext> {
  const loc =
    typeof window !== "undefined" && window.location ? window.location : null;
  return {
    pathname: context?.pathname ?? loc?.pathname ?? "/",
    search: context?.search ?? loc?.search ?? "",
    dev: context?.dev ?? isDevBuild(),
  };
}

/**
 * Funnel events are not sent from dev builds or from a Stripe test-mode
 * return (`session_id=cs_test_…`), the same rule as `purchase`.
 * Headless clients are already dropped by the gtag queue.
 */
export function shouldSkipFunnelEvent(context?: FunnelEventContext): boolean {
  const { search, dev } = currentContext(context);
  if (dev) return true;
  const sessionId = new URLSearchParams(search.replace(/^\?/, "")).get("session_id");
  return Boolean(sessionId && isStripeTestSession(sessionId));
}

export interface PaywallShownInput {
  location: PaywallLocation;
  reason?: PaywallReason;
  plan?: string;
}

const PAYWALL_REASONS: ReadonlySet<string> = new Set([
  "premium_server",
  "ad_redirect",
  "watchlist",
  "trending_today",
  "plans_page",
  "upsell_modal",
  "watchlist_paywall",
  "review_card",
  "pro_banner",
  "promo_strip",
  "header_go_pro",
  "home_promo",
  "user_menu",
]);

export function isPaywallReason(
  value: string | null | undefined,
): value is PaywallReason {
  return Boolean(value && PAYWALL_REASONS.has(value));
}

/**
 * Incoming upsell reason from `/payments/plans` query, if present.
 * Unknown or missing values fall back to `plans_page`.
 */
export function plansPaywallReasonFromSearch(
  search: string | null | undefined,
): PaywallReason {
  const params = new URLSearchParams((search ?? "").replace(/^\?/, ""));
  const raw = params.get("reason") ?? params.get("paywall_reason");
  return isPaywallReason(raw) ? raw : "plans_page";
}

/** GA4 `paywall_shown`: a paywall or upsell became visible. */
export function trackPaywallShown(
  input: PaywallShownInput,
  context?: FunnelEventContext,
): boolean {
  if (shouldSkipFunnelEvent(context)) return false;
  const params: Record<string, unknown> = {
    event_category: "monetisation",
    page: paywallPageFromPath(currentContext(context).pathname),
    location: input.location,
    plan: input.plan ?? PRO_PLAN_CODE,
    paywall_reason: input.reason || input.location,
  };
  return gtag("event", "paywall_shown", params);
}

export interface PlanCtaClickInput {
  location: PaywallLocation;
  cta: PlanCtaType;
  plan?: string;
}

/** GA4 `plan_cta_click`: a Pro / plans CTA was clicked. */
export function trackPlanCtaClick(
  input: PlanCtaClickInput,
  context?: FunnelEventContext,
): boolean {
  if (shouldSkipFunnelEvent(context)) return false;
  return gtag("event", "plan_cta_click", {
    event_category: "monetisation",
    page: paywallPageFromPath(currentContext(context).pathname),
    location: input.location,
    cta: input.cta,
    plan: input.plan ?? PRO_PLAN_CODE,
  });
}
