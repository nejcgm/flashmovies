import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkoutSessionIdFromSearch } from "../../../src/pages/payments/purchaseReturn.ts";
import { PRO_LIFETIME_ITEM } from "../../../src/utils/analytics.ts";
import {
  dispatchPageView,
  gtagWillRunCommand,
  resetGaRuntimeForTests,
} from "../../../src/utils/gaPageView.ts";
import { normalizeInitialBrowserPath } from "../../../src/utils/urlPath.ts";
import {
  hasRecordedPurchase,
  purchaseStorageKey,
  trackPurchase,
  type PurchaseStorage,
} from "../../../src/utils/analytics.ts";

const SUCCESS_TEMPLATE =
  "/payments/plans?session_id={CHECKOUT_SESSION_ID}";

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

describe("stripe success return", () => {
  it("reads the session id the API success_url substitutes, including a trailing slash", () => {
    const sessionId = "cs_live_a1b2c3";
    const substituted = SUCCESS_TEMPLATE.replace(
      "{CHECKOUT_SESSION_ID}",
      sessionId,
    );
    assert.equal(substituted, `/payments/plans?session_id=${sessionId}`);
    assert.equal(
      checkoutSessionIdFromSearch(substituted.split("?")[1] ?? ""),
      sessionId,
    );

    const calls: unknown[][] = [];
    assert.equal(
      normalizeInitialBrowserPath(
        {
          pathname: "/payments/plans/",
          search: `?session_id=${sessionId}`,
          hash: "",
        },
        {
          state: null,
          replaceState(...args: unknown[]) {
            calls.push(args);
          },
        },
      ),
      true,
    );
    assert.deepEqual(calls, [
      [null, "", `/payments/plans?session_id=${sessionId}`],
    ]);
    assert.equal(
      checkoutSessionIdFromSearch(`?session_id=${sessionId}`),
      sessionId,
    );
  });

  it("does not treat the unsubstituted template or a payment flag as a session id", () => {
    assert.equal(
      checkoutSessionIdFromSearch("session_id={CHECKOUT_SESSION_ID}"),
      null,
    );
    assert.equal(checkoutSessionIdFromSearch("payment=success"), null);
    assert.equal(checkoutSessionIdFromSearch(""), null);
  });
});

describe("purchase hit survives the return-url cleanup", () => {
  it("queues one beacon purchase through gtag and does not mark storage before gtag exists", () => {
    const queued: unknown[] = [];
    const target = globalThis as typeof globalThis & {
      window: Window;
      document: Document;
    };
    target.window = {
      dataLayer: queued,
      location: {
        origin: "https://flashmovies.xyz",
        pathname: "/payments/plans",
        search: "?session_id=cs_test_return",
      },
      navigator: { webdriver: false, userAgent: "Mozilla/5.0 Chrome/120.0.0.0" },
      addEventListener() {},
    } as unknown as Window;
    target.document = {
      title: "Plans — Flash Movies",
      referrer: "https://checkout.stripe.com/c/pay/cs_test_return",
      createElement() {
        return { addEventListener() {} };
      },
      head: { appendChild() {} },
      addEventListener() {},
    } as unknown as Document;
    resetGaRuntimeForTests();

    const storage = memoryStorage();
    const sessionId = "cs_test_return";
    assert.equal(trackPurchase(sessionId, storage), false);
    assert.equal(hasRecordedPurchase(sessionId, storage), false);
    assert.equal(storage.getItem(purchaseStorageKey(sessionId)), null);

    dispatchPageView(
      {
        page_title: "Plans — Flash Movies",
        page_location: `https://flashmovies.xyz/payments/plans?session_id=${sessionId}`,
      },
      "G-TEST",
    );

    let callbackRan = false;
    assert.equal(
      trackPurchase(sessionId, storage, {
        eventCallback: () => {
          callbackRan = true;
        },
      }),
      true,
    );
    assert.equal(trackPurchase(sessionId, storage), false);
    assert.equal(hasRecordedPurchase(sessionId, storage), true);

    const purchases = (queued.filter(gtagWillRunCommand) as unknown[][]).filter(
      (command) => command[1] === "purchase",
    );
    assert.equal(purchases.length, 1);
    assert.equal(Array.isArray(purchases[0]), false);
    const params = purchases[0][2] as {
      transaction_id: string;
      value: number;
      currency: string;
      transport_type: string;
      event_callback?: () => void;
      items: unknown[];
    };
    assert.equal(params.transaction_id, sessionId);
    assert.equal(params.value, 6.99);
    assert.equal(params.currency, "USD");
    assert.equal(params.transport_type, "beacon");
    assert.deepEqual(params.items, [{ ...PRO_LIFETIME_ITEM }]);
    assert.equal(typeof params.event_callback, "function");
    assert.equal(callbackRan, false);
    params.event_callback?.();
    assert.equal(callbackRan, true);

    const landing = (queued.filter(gtagWillRunCommand) as unknown[][]).find(
      (command) => command[1] === "page_view",
    );
    const landingParams = landing?.[2] as {
      referrer_host?: string;
      in_app_browser?: string;
    };
    assert.equal(landingParams.referrer_host, "");
    assert.equal(landingParams.in_app_browser, "none");
    assert.equal(
      Object.prototype.hasOwnProperty.call(params, "referrer_host"),
      false,
    );
    assert.equal(
      Object.prototype.hasOwnProperty.call(params, "in_app_browser"),
      false,
    );
  });
});
