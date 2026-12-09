/**
 * Decides whether a Stripe Checkout Session may be reported to GA4 as a purchase.
 * Only a live-mode, complete, paid, one-time payment owned by the requesting user qualifies.
 */
/** Same pattern as the web client. Length is capped by the DTO (255). */
export const LIVE_CHECKOUT_SESSION_ID = /^cs_live_[A-Za-z0-9]+$/;

export type PurchaseVerificationReason =
  | 'paid'
  | 'invalid_id'
  | 'not_found'
  | 'retry'
  | 'test_mode'
  | 'not_paid'
  | 'other_user'
  | 'already_tracked';

export interface CheckoutSessionLike {
  id: string;
  status: string | null;
  payment_status: string;
  mode: string;
  livemode: boolean;
  metadata: Record<string, string> | null;
  amount_total: number | null;
  currency: string | null;
}

export interface PurchaseVerification {
  track: boolean;
  reason: PurchaseVerificationReason;
  transactionId: string | null;
  value: number | null;
  currency: string | null;
}

export function isLiveCheckoutSessionId(sessionId: unknown): sessionId is string {
  return typeof sessionId === 'string' && LIVE_CHECKOUT_SESSION_ID.test(sessionId);
}

/**
 * True only when Stripe itself says this Checkout Session does not exist.
 * `type` / `rawType` are what `StripeInvalidRequestError` sets; a timeout,
 * rate limit, connection, API or auth error must not match.
 */
export function isMissingCheckoutSession(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const error = err as { type?: unknown; rawType?: unknown; code?: unknown; statusCode?: unknown };
  const invalidRequest =
    error.type === 'StripeInvalidRequestError' || error.rawType === 'invalid_request_error';
  if (!invalidRequest) return false;
  return error.code === 'resource_missing' || error.statusCode === 404;
}

export function rejectPurchase(reason: Exclude<PurchaseVerificationReason, 'paid'>): PurchaseVerification {
  return { track: false, reason, transactionId: null, value: null, currency: null };
}

/** Checks the Stripe session itself. The once-only claim happens after this returns `paid`. */
export function checkPaidSessionForUser(
  session: CheckoutSessionLike,
  userId: number,
): PurchaseVerification {
  if (!session.livemode) return rejectPurchase('test_mode');
  if (session.mode !== 'payment' || session.status !== 'complete' || session.payment_status !== 'paid') {
    return rejectPurchase('not_paid');
  }
  if (session.metadata?.userId !== String(userId)) return rejectPurchase('other_user');
  return {
    track: true,
    reason: 'paid',
    transactionId: session.id,
    value: typeof session.amount_total === 'number' ? session.amount_total / 100 : null,
    currency: session.currency ? session.currency.toUpperCase() : null,
  };
}
