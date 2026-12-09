import type { PurchaseVerificationResponse } from "../../interfaces/payments/index.ts";
import { LIVE_CHECKOUT_SESSION_ID } from "../../utils/analytics.ts";

/**
 * Session id from the Stripe success_url query.
 * The API builds `/payments/plans?session_id={CHECKOUT_SESSION_ID}`.
 * An unsubstituted template is not a real Checkout session.
 */
export function checkoutSessionIdFromSearch(search: string): string | null {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  const hashAt = raw.indexOf("#");
  const query = hashAt >= 0 ? raw.slice(0, hashAt) : raw;
  const id = new URLSearchParams(query).get("session_id")?.trim() ?? "";
  if (!id || id.includes("{") || id.includes("}")) return null;
  return id;
}

const TEST_CHECKOUT_SESSION_ID = /^cs_test_[A-Za-z0-9_]+$/;

export type CheckoutSessionKind = "live" | "test" | "invalid";

/**
 * Only `live` ids are ever verified or reported. Placeholders copied from
 * docs or chat (`...`, `...\``), test-mode ids and anything else are not.
 */
export function checkoutSessionKind(sessionId: string): CheckoutSessionKind {
  if (LIVE_CHECKOUT_SESSION_ID.test(sessionId)) return "live";
  if (TEST_CHECKOUT_SESSION_ID.test(sessionId)) return "test";
  return "invalid";
}

export interface PurchaseReturnDeps {
  isAuthenticated(): boolean;
  hasRecorded(sessionId: string): boolean;
  markRecorded(sessionId: string): void;
  verify(sessionId: string): Promise<PurchaseVerificationResponse>;
  /** Sends GA `purchase`. Returns false when gtag did not take the hit. */
  track(
    transactionId: string,
    purchase: { value: number | null; currency: string | null; eventCallback: () => void },
  ): boolean;
  /** Drops the Stripe return params from the URL. */
  clear(): void;
  /** Pause between retryable verify attempts. Defaults to a short timer. */
  wait?(ms: number): Promise<void>;
}

/**
 * Gaps before the second and third verify. The route allows 2 requests per
 * second, so the attempts land at 0s, 1s and 3s.
 */
const PURCHASE_VERIFY_BACKOFF_MS = [1000, 2000];

function defaultWait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Retries only while Stripe (or the network) has not given a final answer.
 * A 429 from the verify throttle is retried the same way. The last attempt's
 * verdict or error is returned to the caller.
 */
async function verifyWithRetry(
  sessionId: string,
  deps: PurchaseReturnDeps,
): Promise<PurchaseVerificationResponse> {
  const wait = deps.wait ?? defaultWait;
  const lastAttempt = PURCHASE_VERIFY_BACKOFF_MS.length;
  let lastError: unknown;
  for (let attempt = 0; attempt <= lastAttempt; attempt += 1) {
    try {
      const verdict = await deps.verify(sessionId);
      const retryable = verdict.reason === "retry" && attempt < lastAttempt;
      if (!retryable) return verdict;
    } catch (error) {
      lastError = error;
      if (attempt >= lastAttempt) throw error;
    }
    await wait(PURCHASE_VERIFY_BACKOFF_MS[attempt] ?? 0);
  }
  throw lastError instanceof Error ? lastError : new Error("Purchase verification failed");
}

export type PurchaseReturnOutcome =
  | "invalid"
  | "test"
  | "already_recorded"
  | "signed_out"
  | "verify_failed"
  | "rejected"
  | "sent"
  | "not_sent";

/** Server reasons that will never turn into a purchase for this browser. */
const FINAL_REJECTIONS = new Set([
  "already_tracked",
  "invalid_id",
  "test_mode",
  "other_user",
  "not_found",
]);

/**
 * Stripe success return. GA `purchase` is sent only after the API has
 * confirmed a live, paid session for this user and claimed it once
 * (server-side dedupe on the session id). `transaction_id` is the id.
 */
export async function settleCheckoutReturn(
  sessionId: string,
  deps: PurchaseReturnDeps,
): Promise<PurchaseReturnOutcome> {
  const kind = checkoutSessionKind(sessionId);
  if (kind !== "live") {
    deps.clear();
    return kind;
  }
  if (deps.hasRecorded(sessionId)) {
    deps.clear();
    return "already_recorded";
  }
  // Verification needs the buyer's login. Without it nothing is reported.
  if (!deps.isAuthenticated()) {
    deps.clear();
    return "signed_out";
  }

  let verdict: PurchaseVerificationResponse;
  try {
    verdict = await verifyWithRetry(sessionId, deps);
  } catch {
    // Network failure, 429, or 5xx: keep session_id and do not write the dedupe key.
    return "verify_failed";
  }

  if (!verdict.track || !verdict.transactionId) {
    // `retry` is not final. A later load of this URL can ask Stripe again.
    if (verdict.reason === "retry") return "verify_failed";
    if (FINAL_REJECTIONS.has(verdict.reason)) deps.markRecorded(sessionId);
    deps.clear();
    return "rejected";
  }

  // Leave session_id in the URL until gtag has accepted the beacon.
  // Clearing it in this turn aborts the purchase collect.
  const sent = deps.track(verdict.transactionId, {
    value: verdict.value,
    currency: verdict.currency,
    eventCallback: deps.clear,
  });
  if (!sent) {
    deps.clear();
    return "not_sent";
  }
  return "sent";
}
