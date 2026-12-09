import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FIRST_TOUCH_STORAGE_KEY,
  GA_ACTIVITY_THROTTLE_MS,
  GA_SESSION_IDLE_MS,
  buildLandingParams,
  describeExternalReferrer,
  detectInAppBrowser,
  hasUtmParams,
  isHeadlessAnalyticsClient,
  isNonExternalReferrerHost,
  loadOrCreateFirstTouch,
  sessionActivityEffect,
  shouldRenewGaSession,
  type FirstTouchStorage,
} from "../../src/utils/gaAttribution.ts";

function memoryStorage(initial: Record<string, string> = {}): FirstTouchStorage & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem(key: string) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key: string, value: string) {
      data[key] = value;
    },
  };
}

describe("headless analytics clients", () => {
  it("skips webdriver and headless user agents", () => {
    assert.equal(isHeadlessAnalyticsClient(null), false);
    assert.equal(isHeadlessAnalyticsClient(undefined), false);
    assert.equal(
      isHeadlessAnalyticsClient({ webdriver: false, userAgent: "Mozilla/5.0 Chrome/120.0.0.0" }),
      false,
    );
    assert.equal(
      isHeadlessAnalyticsClient({ webdriver: true, userAgent: "Mozilla/5.0 Chrome/120.0.0.0" }),
      true,
    );
    for (const userAgent of [
      "Mozilla/5.0 HeadlessChrome/120.0.0.0",
      "Some Prerender bot",
      "Mozilla/5.0 Chrome-Lighthouse",
    ]) {
      assert.equal(isHeadlessAnalyticsClient({ webdriver: false, userAgent }), true, userAgent);
    }
  });
});

describe("external referrer", () => {
  it("keeps origin and path, drops the query, and truncates to 100 characters", () => {
    assert.deepEqual(describeExternalReferrer(""), {
      raw_referrer: "",
      referrer_host: "",
    });
    assert.deepEqual(describeExternalReferrer("https://www.google.com/search?q=secret+title"), {
      raw_referrer: "https://www.google.com/search",
      referrer_host: "www.google.com",
    });
    assert.deepEqual(describeExternalReferrer("https://news.example.com/a/b/"), {
      raw_referrer: "https://news.example.com/a/b",
      referrer_host: "news.example.com",
    });
    const longPath = `/p/${"a".repeat(120)}`;
    const described = describeExternalReferrer(`https://example.com${longPath}?token=secret`);
    assert.equal(described.raw_referrer.length, 100);
    assert.equal(described.raw_referrer.startsWith("https://example.com/p/"), true);
    assert.equal(described.raw_referrer.includes("token"), false);
    assert.equal(described.referrer_host, "example.com");
  });

  it("drops our hostnames and Stripe checkout returns", () => {
    const hidden = [
      "https://flashmovies.xyz/movie-info?type=movie&id=550",
      "https://www.flashmovies.xyz/",
      "https://FLASHMOVIES.xyz/full-movie",
      "https://checkout.stripe.com/c/pay/cs_test_secret_session",
      "https://pay.stripe.com/pay/cs_live_secret",
      "https://billing.stripe.com/p/session/secret",
    ];
    for (const referrer of hidden) {
      assert.deepEqual(describeExternalReferrer(referrer), {
        raw_referrer: "",
        referrer_host: "",
      }, referrer);
      assert.equal(isNonExternalReferrerHost(new URL(referrer).hostname), true);
    }
    assert.equal(isNonExternalReferrerHost("example.com"), false);
  });
});

describe("in-app browser", () => {
  it("names the in-app browser and falls through to webview or none", () => {
    const cases: Array<[string, string]> = [
      ["Mozilla/5.0 FBAN/FBIOS", "facebook"],
      ["Mozilla/5.0 FBAV/400.0", "facebook"],
      ["Mozilla/5.0 Instagram 312.0.0", "instagram"],
      ["Mozilla/5.0 musical_ly_2023", "tiktok"],
      ["Mozilla/5.0 BytedanceWebview/1.0", "tiktok"],
      ["Mozilla/5.0 Telegram/10.0", "telegram"],
      ["Mozilla/5.0 WhatsApp/2.23", "whatsapp"],
      ["Mozilla/5.0 Snapchat/12.0", "snapchat"],
      ["Mozilla/5.0 (iPhone) Line/13.0.0", "line"],
      ["Mozilla/5.0 Twitter for iPhone", "twitter"],
      ["Mozilla/5.0 Discord/200", "discord"],
      ["Mozilla/5.0 Reddit/2024", "reddit"],
      ["Mozilla/5.0 LinkedInApp/9", "linkedin"],
      ["Mozilla/5.0 Pinterest/11", "pinterest"],
      ["Mozilla/5.0 MicroMessenger/8.0", "wechat"],
      ["Mozilla/5.0 (Linux; Android 13; wv) AppleWebKit/537.36", "webview"],
      ["Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0", "none"],
      ["Mozilla/5.0 (Linux; Android 10) AppleWebKit Chrome/120", "none"],
    ];
    for (const [userAgent, expected] of cases) {
      assert.equal(detectInAppBrowser(userAgent), expected, userAgent);
    }
    assert.equal(
      detectInAppBrowser("Mozilla/5.0 FBAN/FBIOS; wv"),
      "facebook",
    );
  });
});

describe("landing params", () => {
  it("marks utm without copying the query string", () => {
    assert.equal(hasUtmParams(""), false);
    assert.equal(hasUtmParams("?type=movie&id=550"), false);
    assert.equal(hasUtmParams("?type=movie&UTM_Source=ig&id=550"), true);
    const params = buildLandingParams({
      referrer: "https://checkout.stripe.com/c/pay/cs_test_secret",
      landingPath: "/payments/plans",
      search: "?session_id=cs_test_secret&utm_medium=checkout",
      userAgent: "Mozilla/5.0 Chrome/120.0.0.0",
    });
    assert.deepEqual(params, {
      raw_referrer: "",
      referrer_host: "",
      landing_path: "/payments/plans",
      in_app_browser: "none",
      utm_present: true,
    });
    assert.equal(JSON.stringify(params).includes("cs_test_secret"), false);
  });
});

describe("session idle", () => {
  it("renews only after more than 29 minutes since the last hit", () => {
    const last = 1_000_000;
    assert.equal(shouldRenewGaSession(last + GA_SESSION_IDLE_MS, last), false);
    assert.equal(shouldRenewGaSession(last + GA_SESSION_IDLE_MS + 1, last), true);
    assert.equal(shouldRenewGaSession(Date.now(), 0), false);
    assert.equal(GA_SESSION_IDLE_MS, 29 * 60 * 1000);
  });

  it("refreshes an active session and throttles keep-alives, but still renews after idle", () => {
    const start = 1_000_000;
    const lastHit = start;
    let lastCheck = 0;
    for (let step = 1; step <= 2; step += 1) {
      const now = start + step * 10 * 60 * 1000;
      assert.equal(sessionActivityEffect(now, lastHit, lastCheck), "refresh");
      // lastHit stays at the last real collect; only lastCheck moves.
      lastCheck = now;
      assert.equal(
        sessionActivityEffect(now + 1_000, lastHit, lastCheck),
        "ignore",
      );
    }
    const afterHalfHour = lastHit + 31 * 60 * 1000;
    assert.equal(sessionActivityEffect(afterHalfHour, lastHit, lastCheck), "renew");
    assert.equal(
      sessionActivityEffect(lastHit + GA_SESSION_IDLE_MS, lastHit, 0),
      "refresh",
    );
    assert.equal(GA_ACTIVITY_THROTTLE_MS, 10_000);
    assert.equal(sessionActivityEffect(start, 0, 0), "ignore");
  });
});

describe("first touch", () => {
  it("writes the first host, path, and date once", () => {
    const storage = memoryStorage();
    const first = loadOrCreateFirstTouch(
      storage,
      { referrer_host: "www.google.com", landing_path: "/movie-info" },
      "2026-11-04",
    );
    assert.deepEqual(first, {
      first_referrer_host: "www.google.com",
      first_landing_path: "/movie-info",
      first_seen: "2026-11-04",
    });
    const second = loadOrCreateFirstTouch(
      storage,
      { referrer_host: "checkout.stripe.com", landing_path: "/payments/plans" },
      "2026-12-01",
    );
    assert.deepEqual(second, first);
    assert.equal(Object.keys(storage.data).length, 1);
    assert.equal(storage.data[FIRST_TOUCH_STORAGE_KEY], JSON.stringify(first));
  });

  it("replaces unreadable storage and still returns a record without storage", () => {
    const storage = memoryStorage({ [FIRST_TOUCH_STORAGE_KEY]: "{not-json" });
    const created = loadOrCreateFirstTouch(
      storage,
      { referrer_host: "", landing_path: "/" },
      "2026-11-04",
    );
    assert.equal(created.first_landing_path, "/");
    assert.equal(created.first_seen, "2026-11-04");
    const unsaved = loadOrCreateFirstTouch(
      null,
      { referrer_host: "news.example.com", landing_path: "/full-movie" },
      "2026-11-04",
    );
    assert.equal(unsaved.first_referrer_host, "news.example.com");
  });
});
