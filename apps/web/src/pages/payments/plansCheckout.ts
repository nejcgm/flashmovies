import type { CheckoutSource } from "../../interfaces/analytics/index.ts";
import { checkoutErrorDetails } from "../../utils/analytics.ts";

export const CHECKOUT_START_ERROR_MESSAGE =
  "We couldn't start checkout. Please try again.";

export const CHECKOUT_RETRY_LABEL = "Retry";

export type PlansCheckoutKind = "initial" | "retry";

export interface PlansCheckoutState {
  pending: boolean;
  error: string | null;
  source: CheckoutSource | null;
}

export interface PlansCheckoutSession {
  current: PlansCheckoutState;
}

export interface RunPlansCheckoutInput {
  source: CheckoutSource;
  kind: PlansCheckoutKind;
  createCheckout: () => Promise<{ url: string }>;
  onState: (state: PlansCheckoutState) => void;
  onBegin: (source: CheckoutSource) => void;
  onRetry: (source: CheckoutSource) => void;
  onError: (errorCode: string, errorMessage: string, err: unknown) => void;
  redirect: (url: string) => void;
}

export function idlePlansCheckout(): PlansCheckoutState {
  return { pending: false, error: null, source: null };
}

/** `checkout_origin=register` is the post-register redirect. Anything else is login. */
export function checkoutSourceFromOrigin(origin: string | null): CheckoutSource {
  return origin === "register" ? "after_register" : "after_login";
}

/**
 * One checkout request at a time. A second call while `pending` is a no-op
 * so a double click cannot start two sessions or fire a second event.
 * The in-flight flag stays set after a redirect so the click cannot repeat
 * before the browser leaves the page.
 */
export async function runPlansCheckout(
  session: PlansCheckoutSession,
  input: RunPlansCheckoutInput,
): Promise<PlansCheckoutState> {
  if (session.current.pending) return session.current;

  const pending: PlansCheckoutState = {
    pending: true,
    error: session.current.error,
    source: input.source,
  };
  session.current = pending;
  input.onState(pending);

  if (input.kind === "retry") input.onRetry(input.source);
  else input.onBegin(input.source);

  try {
    const { url } = await input.createCheckout();
    input.redirect(url);
    return session.current;
  } catch (err) {
    const { error_code, error_message } = checkoutErrorDetails(err);
    const failed: PlansCheckoutState = {
      pending: false,
      error: CHECKOUT_START_ERROR_MESSAGE,
      source: input.source,
    };
    session.current = failed;
    input.onState(failed);
    input.onError(error_code, error_message, err);
    return failed;
  }
}
