import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CheckoutSource } from "../../../src/interfaces/analytics/index.ts";
import {
  CHECKOUT_RETRY_LABEL,
  CHECKOUT_START_ERROR_MESSAGE,
  checkoutSourceFromOrigin,
  idlePlansCheckout,
  runPlansCheckout,
  type PlansCheckoutSession,
  type PlansCheckoutState,
  type RunPlansCheckoutInput,
} from "../../../src/pages/payments/plansCheckout.ts";
import {
  trackBeginCheckout,
  trackCheckoutError,
  trackCheckoutRetry,
} from "../../../src/utils/analytics.ts";

function installGtag() {
  const events: unknown[][] = [];
  const target = globalThis as typeof globalThis & {
    window: { gtag: (...args: unknown[]) => void };
  };
  target.window = {
    gtag: (...args: unknown[]) => {
      events.push(args);
    },
  };
  return events;
}

function httpError(status: number, message: string) {
  const error = new Error(message) as Error & {
    response?: { status: number };
  };
  error.response = { status };
  return error;
}

function harness(createCheckout: RunPlansCheckoutInput["createCheckout"]) {
  const events = installGtag();
  const session: PlansCheckoutSession = { current: idlePlansCheckout() };
  const states: PlansCheckoutState[] = [];
  let redirected = "";

  const run = (
    source: CheckoutSource,
    kind: RunPlansCheckoutInput["kind"],
  ) =>
    runPlansCheckout(session, {
      source,
      kind,
      createCheckout,
      onState: (state) => {
        states.push(state);
      },
      onBegin: (checkoutSource) =>
        trackBeginCheckout("pro_lifetime", checkoutSource),
      onRetry: (checkoutSource) =>
        trackCheckoutRetry("pro_lifetime", checkoutSource),
      onError: (errorCode, errorMessage) => {
        trackCheckoutError(errorCode, errorMessage);
      },
      redirect: (url) => {
        redirected = url;
      },
    });

  return { events, session, states, run, get redirected() { return redirected; } };
}

describe("plans checkout retry", () => {
  it("uses the register origin after the register redirect", () => {
    assert.equal(checkoutSourceFromOrigin("register"), "after_register");
    assert.equal(checkoutSourceFromOrigin("login"), "after_login");
    assert.equal(checkoutSourceFromOrigin(null), "after_login");
    assert.equal(CHECKOUT_RETRY_LABEL, "Retry");
    assert.equal(
      CHECKOUT_START_ERROR_MESSAGE,
      "We couldn't start checkout. Please try again.",
    );
  });

  it("shows the error after a failed start, then retries into a redirect", async () => {
    let calls = 0;
    const flow = harness(async () => {
      calls += 1;
      if (calls === 1) {
        throw httpError(
          502,
          "Checkout failed for fan@example.com via https://pay.example/secret",
        );
      }
      return { url: "https://checkout.stripe.com/c/pay/cs_test_retry" };
    });

    const failed = await flow.run("after_register", "initial");
    assert.equal(failed.pending, false);
    assert.equal(failed.error, CHECKOUT_START_ERROR_MESSAGE);
    assert.equal(failed.source, "after_register");
    assert.equal(flow.redirected, "");
    assert.equal(calls, 1);

    const succeeded = await flow.run("after_register", "retry");
    assert.equal(succeeded.pending, true);
    assert.equal(succeeded.error, CHECKOUT_START_ERROR_MESSAGE);
    assert.equal(
      flow.redirected,
      "https://checkout.stripe.com/c/pay/cs_test_retry",
    );
    assert.equal(calls, 2);

    const ignored = await flow.run("after_register", "retry");
    assert.equal(ignored.pending, true);
    assert.equal(calls, 2);

    assert.deepEqual(flow.events, [
      [
        "event",
        "begin_checkout",
        {
          event_category: "monetisation",
          event_label: "pro_lifetime",
          checkout_source: "after_register",
          currency: "USD",
          value: 6.99,
          items: [
            {
              item_id: "pro_lifetime",
              item_name: "Pro Lifetime",
              item_category: "subscription",
              price: 6.99,
              quantity: 1,
            },
          ],
        },
      ],
      [
        "event",
        "checkout_error",
        {
          error_code: "http_502",
          error_message: "Checkout failed for [email] via [url]",
        },
      ],
      [
        "event",
        "checkout_retry",
        {
          event_category: "monetisation",
          event_label: "pro_lifetime",
          checkout_source: "after_register",
        },
      ],
    ]);
  });

  it("ignores a second submit while checkout is in flight", async () => {
    let release: (value: { url: string }) => void = () => {};
    const gate = new Promise<{ url: string }>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    const flow = harness(() => {
      calls += 1;
      return gate;
    });

    const first = flow.run("logged_in", "initial");
    const second = await flow.run("logged_in", "retry");

    assert.equal(calls, 1);
    assert.equal(second.pending, true);
    assert.equal(
      flow.events.filter((event) => event[1] === "checkout_retry").length,
      0,
    );
    assert.equal(
      flow.events.filter((event) => event[1] === "begin_checkout").length,
      1,
    );

    release({ url: "https://checkout.stripe.com/c/pay/cs_test_once" });
    const finished = await first;
    assert.equal(finished.pending, true);
    assert.equal(
      flow.redirected,
      "https://checkout.stripe.com/c/pay/cs_test_once",
    );
    assert.equal(calls, 1);
    assert.equal(
      flow.events.filter((event) => event[1] === "checkout_error").length,
      0,
    );
  });

  it("keeps the error and fires checkout_error again when retry fails", async () => {
    const flow = harness(async () => {
      throw httpError(500, "upstream down");
    });

    await flow.run("logged_in", "initial");
    const retried = await flow.run("logged_in", "retry");

    assert.equal(retried.pending, false);
    assert.equal(retried.error, CHECKOUT_START_ERROR_MESSAGE);
    assert.equal(flow.redirected, "");
    assert.deepEqual(
      flow.events.map((event) => event[1]),
      ["begin_checkout", "checkout_error", "checkout_retry", "checkout_error"],
    );
    assert.deepEqual(flow.events[3], [
      "event",
      "checkout_error",
      {
        error_code: "http_500",
        error_message: "upstream down",
      },
    ]);
  });
});
