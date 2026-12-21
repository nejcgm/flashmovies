import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  paywallPageFromPath,
  shouldSkipFunnelEvent,
  trackPaywallShown,
  trackPlanCtaClick,
} from "../../src/utils/analytics.ts";
import {
  dispatchPageView,
  gtagWillRunCommand,
  resetGaRuntimeForTests,
} from "../../src/utils/gaPageView.ts";

type Target = typeof globalThis & { window?: unknown; document?: unknown };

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

describe("paywall page param", () => {
  it("maps routes to stable page types", () => {
    assert.equal(paywallPageFromPath("/"), "home");
    assert.equal(paywallPageFromPath("/payments/plans"), "plans");
    assert.equal(paywallPageFromPath("/payments/plans/"), "plans");
    assert.equal(paywallPageFromPath("/auth/register"), "auth");
    assert.equal(paywallPageFromPath("/movie-info"), "movie_info");
    assert.equal(paywallPageFromPath("/full-movie"), "full_movie");
    assert.equal(paywallPageFromPath("/watchlist"), "watchlist");
  });
});

describe("paywall_shown", () => {
  it("sends page, location, plan and the upsell reason", () => {
    const calls = withGtag("/full-movie", "?id=1&type=movie");
    assert.equal(trackPaywallShown({ location: "upsell_modal", reason: "premium_server" }), true);
    assert.deepEqual(calls, [
      [
        "event",
        "paywall_shown",
        {
          event_category: "monetisation",
          page: "full_movie",
          location: "upsell_modal",
          plan: "pro_lifetime",
          paywall_reason: "premium_server",
        },
      ],
    ]);
  });

  it("defaults paywall_reason to location for inline paywalls", () => {
    const calls = withGtag("/payments/plans");
    trackPaywallShown({ location: "plans_page" });
    const params = calls[0][2] as Record<string, unknown>;
    assert.equal(params.page, "plans");
    assert.equal(params.location, "plans_page");
    assert.equal(params.paywall_reason, "plans_page");
  });
});

describe("plan_cta_click", () => {
  it("sends page, location, cta and plan", () => {
    const calls = withGtag("/payments/plans");
    assert.equal(trackPlanCtaClick({ location: "plans_page", cta: "get_pro" }), true);
    assert.deepEqual(calls[0], [
      "event",
      "plan_cta_click",
      {
        event_category: "monetisation",
        page: "plans",
        location: "plans_page",
        cta: "get_pro",
        plan: "pro_lifetime",
      },
    ]);
  });

  it("accepts an explicit page context", () => {
    const calls = withGtag("/");
    trackPlanCtaClick({ location: "review_card", cta: "view_plans" }, { pathname: "/movie-info", search: "", dev: false });
    assert.equal((calls[0][2] as { page: string }).page, "movie_info");
  });
});

describe("funnel events follow the cs_test_ / dev skip", () => {
  it("skips a Stripe test-mode return and dev builds", () => {
    assert.equal(shouldSkipFunnelEvent({ search: "?session_id=cs_test_abc", dev: false }), true);
    assert.equal(shouldSkipFunnelEvent({ search: "", dev: true }), true);
    assert.equal(shouldSkipFunnelEvent({ search: "?session_id=cs_live_abc", dev: false }), false);
    assert.equal(shouldSkipFunnelEvent({ search: "", dev: false }), false);
  });

  it("sends nothing when skipped", () => {
    const calls = withGtag("/payments/plans", "?session_id=cs_test_smoke_purchase_1");
    assert.equal(trackPaywallShown({ location: "plans_page" }), false);
    assert.equal(trackPlanCtaClick({ location: "plans_page", cta: "get_pro" }), false);
    assert.equal(trackPlanCtaClick({ location: "plans_page", cta: "get_pro" }, { pathname: "/payments/plans", search: "", dev: true }), false);
    assert.equal(calls.length, 0);
  });

  it("sends nothing when gtag is not installed (headless clients never get it)", () => {
    (globalThis as Target).window = { location: { pathname: "/", search: "" } };
    assert.equal(trackPaywallShown({ location: "pro_banner" }), false);
  });
});

describe("funnel events go through the existing gtag queue", () => {
  it("queues behind the landing page_view like other events", () => {
    const queued: unknown[] = [];
    const target = globalThis as Target;
    target.window = {
      dataLayer: queued,
      location: { origin: "https://flashmovies.xyz", pathname: "/payments/plans", search: "" },
      navigator: { webdriver: false, userAgent: "Mozilla/5.0 Chrome/120.0.0.0" },
      addEventListener() {},
    };
    target.document = {
      title: "Plans — Flash Movies",
      referrer: "",
      createElement() {
        return { addEventListener() {} };
      },
      head: { appendChild() {} },
      addEventListener() {},
    };
    resetGaRuntimeForTests();
    dispatchPageView(
      { page_title: "Plans — Flash Movies", page_location: "https://flashmovies.xyz/payments/plans" },
      "G-TEST",
    );
    assert.equal(trackPaywallShown({ location: "plans_page" }), true);
    assert.equal(trackPlanCtaClick({ location: "plans_page", cta: "sign_in" }), true);
    const events = (queued.filter(gtagWillRunCommand) as unknown[][])
      .filter((command) => command[0] === "event")
      .map((command) => command[1]);
    assert.deepEqual(events.slice(-2), ["paywall_shown", "plan_cta_click"]);
    assert.ok(events.indexOf("page_view") < events.indexOf("paywall_shown"));
  });
});
