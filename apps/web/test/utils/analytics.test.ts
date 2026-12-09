import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PRO_PRICE } from "../../src/config/proCheckoutPaths.ts";
import {
  PRO_LIFETIME_ITEM,
  checkoutErrorDetails,
  purchaseStorageKey,
  trackBeginCheckout,
  trackCheckoutError,
  trackCheckoutRetry,
  trackPlansAuthIntent,
  trackPurchase,
  trackSignUp,
  trackViewItem,
  type PurchaseStorage,
} from "../../src/utils/analytics.ts";

const EXPECTED_ITEM = {
  item_id: "pro_lifetime",
  item_name: "Pro lifetime",
  price: 6.99,
  quantity: 1,
};

function memoryStorage(initial: Record<string, string> = {}): PurchaseStorage & {
  values: Map<string, string>;
} {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
  };
}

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

describe("pro lifetime item", () => {
  it("matches the $6.99 one-time price", () => {
    assert.equal(PRO_PRICE, 6.99);
    assert.deepEqual(PRO_LIFETIME_ITEM, EXPECTED_ITEM);
  });
});

describe("existing monetisation events", () => {
  it("keeps plans_auth_intent and begin_checkout payloads", () => {
    const events = installGtag();
    trackPlansAuthIntent("register");
    trackBeginCheckout("pro_lifetime", "after_login");
    assert.deepEqual(events, [
      [
        "event",
        "plans_auth_intent",
        {
          event_category: "monetisation",
          intent: "register",
          page: "plans",
        },
      ],
      [
        "event",
        "begin_checkout",
        {
          event_category: "monetisation",
          event_label: "pro_lifetime",
          checkout_source: "after_login",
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
    ]);
  });
});

describe("view_item and sign_up", () => {
  it("sends view_item for the Pro lifetime item", () => {
    const events = installGtag();
    trackViewItem();
    assert.deepEqual(events, [
      [
        "event",
        "view_item",
        {
          currency: "USD",
          value: 6.99,
          items: [EXPECTED_ITEM],
        },
      ],
    ]);
  });

  it("sends sign_up with the registration method", () => {
    const events = installGtag();
    trackSignUp("email");
    assert.deepEqual(events, [["event", "sign_up", { method: "email" }]]);
  });
});

describe("purchase dedupe", () => {
  it("fires purchase once per session id and stores that id", () => {
    const events = installGtag();
    const storage = memoryStorage();
    const sessionId = "cs_live_123";

    assert.equal(trackPurchase(sessionId, storage), true);
    assert.equal(trackPurchase(sessionId, storage), false);
    assert.equal(storage.getItem(purchaseStorageKey(sessionId)), "1");
    assert.equal(events.length, 1);
    assert.deepEqual(events[0], [
      "event",
      "purchase",
      {
        transaction_id: sessionId,
        value: 6.99,
        currency: "USD",
        items: [EXPECTED_ITEM],
        transport_type: "beacon",
      },
    ]);
  });

  it("sends a new purchase for a different session id", () => {
    const events = installGtag();
    const storage = memoryStorage();
    assert.equal(trackPurchase("cs_live_one", storage), true);
    assert.equal(trackPurchase("cs_live_two", storage), true);
    assert.deepEqual(
      events.map((event) => (event[2] as { transaction_id: string }).transaction_id),
      ["cs_live_one", "cs_live_two"],
    );
  });

  it("does not record a purchase when gtag is missing, so a later call can send it", () => {
    const target = globalThis as typeof globalThis & { window?: unknown };
    target.window = {};
    const storage = memoryStorage();
    assert.equal(trackPurchase("cs_live_later", storage), false);
    assert.equal(storage.getItem(purchaseStorageKey("cs_live_later")), null);

    const events = installGtag();
    assert.equal(trackPurchase("cs_live_later", storage), true);
    assert.equal(events.length, 1);
    assert.equal(trackPurchase("cs_live_later", storage), false);
    assert.equal(events.length, 1);
  });

  it("ignores an empty session id", () => {
    const events = installGtag();
    const storage = memoryStorage();
    assert.equal(trackPurchase("", storage), false);
    assert.equal(events.length, 0);
    assert.equal(storage.values.size, 0);
  });
});

describe("checkout_error", () => {
  it("keeps a short status code and strips email addresses and urls", () => {
    const details = checkoutErrorDetails({
      message:
        "Checkout failed for fan@example.com via https://payments.example/secret?token=abc",
      response: { status: 402 },
      code: "ERR_BAD_REQUEST",
    });
    assert.deepEqual(details, {
      error_code: "http_402",
      error_message: "Checkout failed for [email] via [url]",
    });

    const events = installGtag();
    trackCheckoutError(details.error_code, details.error_message);
    assert.deepEqual(events, [
      [
        "event",
        "checkout_error",
        {
          error_code: "http_402",
          error_message: "Checkout failed for [email] via [url]",
        },
      ],
    ]);
  });

  it("uses a short error code when there is no HTTP status", () => {
    assert.deepEqual(
      checkoutErrorDetails({ code: "ERR_NETWORK", message: "Network Error" }),
      { error_code: "ERR_NETWORK", error_message: "Network Error" },
    );
  });

  it("falls back when the error has no safe code or message", () => {
    assert.deepEqual(checkoutErrorDetails(null), {
      error_code: "checkout_failed",
      error_message: "Checkout could not be started",
    });
    assert.deepEqual(
      checkoutErrorDetails({ code: "has spaces", message: "   " }),
      {
        error_code: "checkout_failed",
        error_message: "Checkout could not be started",
      },
    );
  });

  it("truncates a long message", () => {
    const details = checkoutErrorDetails({
      message: "x".repeat(120),
    });
    assert.equal(details.error_message.length, 80);
    assert.equal(details.error_message.endsWith("..."), true);
  });
});

describe("checkout_retry", () => {
  it("sends the plan and the checkout source", () => {
    const events = installGtag();
    trackCheckoutRetry("pro_lifetime", "after_register");
    assert.deepEqual(events, [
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
});
