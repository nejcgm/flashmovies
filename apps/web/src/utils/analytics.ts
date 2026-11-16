import { PRO_PRICE } from "../config/proCheckoutPaths.ts";
import type {
  CheckoutSource,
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
 * Stripe test-mode sessions (`cs_test_…`) are skipped and not stored.
 */
export function trackPurchase(
  sessionId: string,
  storage: PurchaseStorage | null = browserPurchaseStorage(),
  options?: PurchaseTrackOptions,
): boolean {
  if (!sessionId || isStripeTestSession(sessionId)) return false;
  const key = purchaseStorageKey(sessionId);
  try {
    if (storage?.getItem(key)) return false;
  } catch {
    // Storage can throw in private mode. Still try to send once.
  }
  const params: Record<string, unknown> = {
    transaction_id: sessionId,
    value: PRO_PRICE,
    currency: "USD",
    items: [{ ...PRO_LIFETIME_ITEM }],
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
