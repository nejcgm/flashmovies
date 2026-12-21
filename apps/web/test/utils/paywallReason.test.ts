import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  isPaywallReason,
  plansPaywallReasonFromSearch,
  trackPaywallShown,
} from "../../src/utils/analytics.ts";

type Target = typeof globalThis & { window?: unknown };

function withGtag(pathname = "/", search = ""): unknown[][] {
  const calls: unknown[][] = [];
  (globalThis as Target).window = {
    location: { pathname, search, origin: "https://flashmovies.xyz" },
    gtag: (...args: unknown[]) => {
      calls.push(args);
    },
  };
  return calls;
}

describe("paywall_reason", () => {
  it("never omits paywall_reason on paywall_shown", () => {
    const calls = withGtag("/watchlist");
    trackPaywallShown({ location: "watchlist_paywall" });
    const params = calls[0][2] as Record<string, unknown>;
    assert.equal(params.paywall_reason, "watchlist_paywall");
  });

  it("keeps an explicit upsell reason", () => {
    const calls = withGtag("/full-movie");
    trackPaywallShown({ location: "upsell_modal", reason: "premium_server" });
    assert.equal(
      (calls[0][2] as { paywall_reason: string }).paywall_reason,
      "premium_server",
    );
  });

  it("sends watchlist as the watchlist paywall reason", () => {
    const calls = withGtag("/watchlist");
    trackPaywallShown({ location: "watchlist_paywall", reason: "watchlist" });
    assert.equal(
      (calls[0][2] as { paywall_reason: string }).paywall_reason,
      "watchlist",
    );
  });

  it("reads an incoming plans-page reason from the query", () => {
    assert.equal(plansPaywallReasonFromSearch(""), "plans_page");
    assert.equal(plansPaywallReasonFromSearch("?autoCheckout=1"), "plans_page");
    assert.equal(
      plansPaywallReasonFromSearch("?reason=watchlist"),
      "watchlist",
    );
    assert.equal(
      plansPaywallReasonFromSearch("reason=premium_server"),
      "premium_server",
    );
    assert.equal(
      plansPaywallReasonFromSearch("?paywall_reason=ad_redirect"),
      "ad_redirect",
    );
    assert.equal(
      plansPaywallReasonFromSearch("?reason=not_a_reason"),
      "plans_page",
    );
    assert.equal(isPaywallReason("plans_page"), true);
    assert.equal(isPaywallReason("nope"), false);
  });

  it("plans and watchlist pages pass a reason into trackPaywallShown", () => {
    const plans = readFileSync(
      new URL("../../src/pages/payments/PlansPage.tsx", import.meta.url),
      "utf8",
    );
    const watchlist = readFileSync(
      new URL("../../src/pages/watchlist/WatchlistPage.tsx", import.meta.url),
      "utf8",
    );
    assert.match(plans, /plansPaywallReasonFromSearch/);
    assert.match(plans, /reason:\s*incomingPaywallReason\.current/);
    assert.match(
      watchlist,
      /trackPaywallShown\(\{\s*location:\s*"watchlist_paywall",\s*reason:\s*"watchlist"\s*\}\)/,
    );
  });
});
