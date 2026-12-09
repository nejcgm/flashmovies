import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  checkoutSessionIdFromSearch,
  checkoutSessionKind,
  settleCheckoutReturn,
  type PurchaseReturnDeps,
} from "../../../src/pages/payments/purchaseReturn.ts";
import type { PurchaseVerificationResponse } from "../../../src/interfaces/payments/index.ts";
import { PRO_LIFETIME_ITEM } from "../../../src/utils/analytics.ts";
import {
  dispatchPageView,
  gtagWillRunCommand,
  resetGaRuntimeForTests,
} from "../../../src/utils/gaPageView.ts";
import { normalizeInitialBrowserPath } from "../../../src/utils/urlPath.ts";
import {
  hasRecordedPurchase,
  isStripeTestSession,
  markPurchaseRecorded,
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
    const sessionId = "cs_live_return";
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

describe("stripe test-mode purchases", () => {
  function withGtag(): unknown[][] {
    const calls: unknown[][] = [];
    const target = globalThis as typeof globalThis & { window: Window };
    target.window = {
      gtag: (...args: unknown[]) => {
        calls.push(args);
      },
    } as unknown as Window;
    return calls;
  }

  it("recognises cs_test_ session ids only", () => {
    assert.equal(isStripeTestSession("cs_test_a1b2c3"), true);
    assert.equal(isStripeTestSession("cs_live_a1b2c3"), false);
    assert.equal(isStripeTestSession("cs_a1b2c3"), false);
    assert.equal(isStripeTestSession("xcs_test_a1b2c3"), false);
    assert.equal(isStripeTestSession(""), false);
  });

  it("sends no GA purchase for a test session and leaves no dedupe key", () => {
    const calls = withGtag();
    const storage = memoryStorage();
    const sessionId = "cs_test_a1b2c3";
    let callbackRan = false;
    assert.equal(
      trackPurchase(sessionId, storage, {
        eventCallback: () => {
          callbackRan = true;
        },
      }),
      false,
    );
    assert.equal(trackPurchase(sessionId, storage), false);
    assert.equal(calls.length, 0);
    assert.equal(callbackRan, false);
    assert.equal(storage.values.size, 0);
    assert.equal(hasRecordedPurchase(sessionId, storage), false);
  });

  it("still sends a live session purchase once after a test session", () => {
    const calls = withGtag();
    const storage = memoryStorage();
    assert.equal(trackPurchase("cs_test_first", storage), false);
    assert.equal(trackPurchase("cs_live_second", storage), true);
    assert.equal(trackPurchase("cs_live_second", storage), false);
    const purchases = calls.filter((call) => call[1] === "purchase");
    assert.equal(purchases.length, 1);
    assert.equal(
      (purchases[0][2] as { transaction_id: string }).transaction_id,
      "cs_live_second",
    );
    assert.equal(hasRecordedPurchase("cs_live_second", storage), true);
    assert.equal(storage.getItem(purchaseStorageKey("cs_test_first")), null);
  });
});

describe("only live Stripe session ids count", () => {
  it("accepts cs_live_ ids and nothing that merely looks like one", () => {
    assert.equal(checkoutSessionKind("cs_live_a1B2c3D4"), "live");
    assert.equal(checkoutSessionKind("cs_test_smoke_purchase_1"), "test");
    for (const id of [
      "...`",
      "...",
      "\u2026",
      "hello",
      "cs_live_",
      "cs_live_a1b2?",
      "cs_live_a1b2`",
      "cs_live_a b",
      "CS_LIVE_a1b2",
      "cs_xxx",
    ]) {
      assert.equal(checkoutSessionKind(id), "invalid", id);
    }
  });

  it("reads the placeholder ids GA saw, so the page can reject them", () => {
    assert.equal(checkoutSessionIdFromSearch("?session_id=...%60"), "...`");
    assert.equal(checkoutSessionKind("...`"), "invalid");
  });

  it("trackPurchase sends nothing for a placeholder or non-Stripe id", () => {
    const calls: unknown[][] = [];
    (globalThis as typeof globalThis & { window: Window }).window = {
      gtag: (...args: unknown[]) => {
        calls.push(args);
      },
    } as unknown as Window;
    const storage = memoryStorage();
    for (const id of ["...`", "...", "hello", "cs_live_"]) {
      assert.equal(trackPurchase(id, storage), false, id);
    }
    assert.equal(calls.length, 0);
    assert.equal(storage.values.size, 0);
  });
});

describe("purchase is sent only after the API verifies the session", () => {
  const LIVE = "cs_live_a1B2c3D4e5F6";
  const paid: PurchaseVerificationResponse = {
    track: true,
    reason: "paid",
    transactionId: LIVE,
    value: 6.99,
    currency: "USD",
  };

  function harness(
    verify: (id: string) => Promise<PurchaseVerificationResponse>,
    opts: { authed?: boolean; recorded?: string[] } = {},
  ) {
    const log: string[] = [];
    const tracked: { id: string; value: number | null; currency: string | null }[] = [];
    const recorded = new Set(opts.recorded ?? []);
    const deps: PurchaseReturnDeps = {
      isAuthenticated: () => opts.authed ?? true,
      hasRecorded: (id) => recorded.has(id),
      markRecorded: (id) => {
        recorded.add(id);
        log.push("mark");
      },
      verify: async (id) => {
        log.push("verify");
        return verify(id);
      },
      track: (id, purchase) => {
        log.push("track");
        tracked.push({ id, value: purchase.value, currency: purchase.currency });
        purchase.eventCallback();
        return true;
      },
      clear: () => log.push("clear"),
      wait: async () => {
        log.push("wait");
      },
    };
    return { deps, log, tracked, recorded };
  }

  it("waits for verification, then sends the server's id, value and currency", async () => {
    let resolve!: (v: PurchaseVerificationResponse) => void;
    const pending = new Promise<PurchaseVerificationResponse>((r) => {
      resolve = r;
    });
    const h = harness(() => pending);
    const done = settleCheckoutReturn(LIVE, h.deps);
    await Promise.resolve();
    assert.deepEqual(h.log, ["verify"]);
    assert.equal(h.tracked.length, 0);
    resolve({ ...paid, value: 6.99, currency: "EUR" });
    assert.equal(await done, "sent");
    assert.deepEqual(h.log, ["verify", "track", "clear"]);
    assert.deepEqual(h.tracked, [{ id: LIVE, value: 6.99, currency: "EUR" }]);
  });

  it("never asks the API about placeholder, garbage or test ids", async () => {
    for (const id of ["...`", "...", "hello", "cs_test_live_debug_1"]) {
      const h = harness(async () => paid);
      const outcome = await settleCheckoutReturn(id, h.deps);
      assert.notEqual(outcome, "sent", id);
      assert.deepEqual(h.log, ["clear"], id);
    }
  });

  it("sends nothing when signed out or already recorded in this browser", async () => {
    const out = harness(async () => paid, { authed: false });
    assert.equal(await settleCheckoutReturn(LIVE, out.deps), "signed_out");
    assert.deepEqual(out.log, ["clear"]);

    const seen = harness(async () => paid, { recorded: [LIVE] });
    assert.equal(await settleCheckoutReturn(LIVE, seen.deps), "already_recorded");
    assert.deepEqual(seen.log, ["clear"]);
  });

  it("keeps session_id and sends nothing when verification fails", async () => {
    const h = harness(async () => {
      throw new Error("network");
    });
    assert.equal(await settleCheckoutReturn(LIVE, h.deps), "verify_failed");
    assert.deepEqual(h.log, ["verify", "wait", "verify", "wait", "verify"]);
    assert.equal(h.recorded.has(LIVE), false);
    assert.equal(h.log.includes("mark"), false);
    assert.equal(h.log.includes("clear"), false);
  });

  it("spaces verify retries inside the two-per-second limit", async () => {
    const VERIFY_LIMIT = 2;
    const VERIFY_WINDOW_MS = 1000;
    const waits: number[] = [];
    let marks = 0;
    let clears = 0;
    const deps: PurchaseReturnDeps = {
      isAuthenticated: () => true,
      hasRecorded: () => false,
      markRecorded: () => {
        marks += 1;
      },
      verify: async () => {
        throw Object.assign(new Error("Too Many Requests"), {
          response: { status: 429 },
        });
      },
      track: () => false,
      clear: () => {
        clears += 1;
      },
      wait: async (ms: number) => {
        waits.push(ms);
      },
    };
    assert.equal(await settleCheckoutReturn(LIVE, deps), "verify_failed");
    assert.deepEqual(waits, [1000, 2000]);
    assert.equal(marks, 0);
    assert.equal(clears, 0);

    const times = [0];
    for (const gap of waits) times.push((times.at(-1) ?? 0) + gap);
    assert.deepEqual(times, [0, 1000, 3000]);
    for (let i = 0; i < times.length; i += 1) {
      const at = times[i] ?? 0;
      const active = times.filter((t, j) => j <= i && at - t < VERIFY_WINDOW_MS).length;
      assert.ok(
        active <= VERIFY_LIMIT,
        `attempt at ${at}ms overlaps ${active} calls inside ${VERIFY_WINDOW_MS}ms`,
      );
    }
  });

  it("retries a 429 instead of treating it as final", async () => {
    let calls = 0;
    const h = harness(async () => {
      calls += 1;
      if (calls === 1) {
        throw Object.assign(new Error("Too Many Requests"), {
          response: { status: 429 },
        });
      }
      return paid;
    });
    assert.equal(await settleCheckoutReturn(LIVE, h.deps), "sent");
    assert.equal(calls, 2);
    assert.equal(h.recorded.has(LIVE), false);
    assert.equal(h.log.includes("mark"), false);
    assert.deepEqual(h.tracked, [{ id: LIVE, value: 6.99, currency: "USD" }]);
  });

  it("keeps session_id and skips the dedupe key when verification is retryable", async () => {
    const h = harness(async () => ({
      track: false,
      reason: "retry",
      transactionId: null,
      value: null,
      currency: null,
    }));
    assert.equal(await settleCheckoutReturn(LIVE, h.deps), "verify_failed");
    assert.deepEqual(h.log, ["verify", "wait", "verify", "wait", "verify"]);
    assert.equal(h.recorded.has(LIVE), false);
    assert.equal(h.log.includes("mark"), false);
    assert.equal(h.log.includes("clear"), false);
  });

  it("retries a retryable failure and then sends the paid purchase", async () => {
    let calls = 0;
    const h = harness(async () => {
      calls += 1;
      if (calls < 3) {
        return {
          track: false,
          reason: "retry",
          transactionId: null,
          value: null,
          currency: null,
        };
      }
      return paid;
    });
    assert.equal(await settleCheckoutReturn(LIVE, h.deps), "sent");
    assert.deepEqual(h.log, ["verify", "wait", "verify", "wait", "verify", "track", "clear"]);
    assert.deepEqual(h.tracked, [{ id: LIVE, value: 6.99, currency: "USD" }]);
    assert.equal(h.recorded.has(LIVE), false);
  });

  it("still records not_found and drops session_id", async () => {
    const h = harness(async () => ({
      track: false,
      reason: "not_found",
      transactionId: null,
      value: null,
      currency: null,
    }));
    assert.equal(await settleCheckoutReturn(LIVE, h.deps), "rejected");
    assert.deepEqual(h.log, ["verify", "mark", "clear"]);
    assert.equal(h.recorded.has(LIVE), true);
  });

  it("sends nothing for an unpaid or already-claimed session", async () => {
    const unpaid = harness(async () => ({
      track: false,
      reason: "not_paid",
      transactionId: null,
      value: null,
      currency: null,
    }));
    assert.equal(await settleCheckoutReturn(LIVE, unpaid.deps), "rejected");
    assert.deepEqual(unpaid.log, ["verify", "clear"]);

    const claimed = harness(async () => ({
      track: false,
      reason: "already_tracked",
      transactionId: null,
      value: null,
      currency: null,
    }));
    assert.equal(await settleCheckoutReturn(LIVE, claimed.deps), "rejected");
    assert.deepEqual(claimed.log, ["verify", "mark", "clear"]);
    assert.equal(claimed.recorded.has(LIVE), true);
  });

  it("sends one purchase when the return is settled twice (effect re-run, second tab)", async () => {
    const claims = new Set<string>();
    const verify = async (id: string): Promise<PurchaseVerificationResponse> => {
      if (claims.has(id)) {
        return { track: false, reason: "already_tracked", transactionId: null, value: null, currency: null };
      }
      claims.add(id);
      return paid;
    };
    const first = harness(verify);
    const second = harness(verify);
    const outcomes = await Promise.all([
      settleCheckoutReturn(LIVE, first.deps),
      settleCheckoutReturn(LIVE, second.deps),
    ]);
    assert.deepEqual(outcomes.sort(), ["rejected", "sent"]);
    assert.equal(first.tracked.length + second.tracked.length, 1);
  });
});

describe("purchase value and currency", () => {
  it("uses the verified Stripe amount and currency, with the Pro price in USD as fallback", () => {
    const calls: unknown[][] = [];
    (globalThis as typeof globalThis & { window: Window }).window = {
      gtag: (...args: unknown[]) => {
        calls.push(args);
      },
    } as unknown as Window;
    const storage = memoryStorage();
    assert.equal(
      trackPurchase("cs_live_eur1", storage, { value: 5.99, currency: "EUR" }),
      true,
    );
    assert.equal(trackPurchase("cs_live_default1", storage), true);
    const [eur, fallback] = calls.map(
      (call) => call[2] as { value: number; currency: string; transaction_id: string },
    );
    assert.deepEqual(
      [eur.transaction_id, eur.value, eur.currency],
      ["cs_live_eur1", 5.99, "EUR"],
    );
    assert.deepEqual([fallback.value, fallback.currency], [6.99, "USD"]);
  });

  it("markPurchaseRecorded stores the dedupe key and survives blocked storage", () => {
    const storage = memoryStorage();
    markPurchaseRecorded("cs_live_mark1", storage);
    assert.equal(hasRecordedPurchase("cs_live_mark1", storage), true);
    markPurchaseRecorded("cs_live_mark2", {
      getItem: () => null,
      setItem: () => {
        throw new Error("blocked");
      },
    });
  });
});
