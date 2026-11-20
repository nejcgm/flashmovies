import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CHECKOUT_CTA_SELECTOR,
  expiredSessionLoginHref,
  isAdFreeClick,
  isCheckoutPath,
} from "../../src/utils/checkoutPath.ts";

/** Minimal element: `closest` matches when any ancestor matches the selector. */
function el(matchesCheckoutCta: boolean) {
  return {
    closest(selector: string) {
      assert.equal(selector, CHECKOUT_CTA_SELECTOR);
      return matchesCheckoutCta ? {} : null;
    },
  };
}

describe("checkout path", () => {
  it("covers plans, the Stripe return, login and register", () => {
    for (const path of [
      "/payments/plans",
      "/payments/plans/",
      "/payments/remove-pro",
      "/auth/login",
      "/auth/register",
    ]) {
      assert.equal(isCheckoutPath(path), true, path);
    }
    for (const path of ["/", "/movie-info", "/full-movie", "/paymentsx", "/authors", "/list/popular"]) {
      assert.equal(isCheckoutPath(path), false, path);
    }
  });
});

describe("ad redirect stays off checkout", () => {
  it("never fires on the plans, login or register pages, whatever was tapped", () => {
    assert.equal(isAdFreeClick("/payments/plans", el(false)), true);
    assert.equal(isAdFreeClick("/auth/register", el(false)), true);
    assert.equal(isAdFreeClick("/auth/login", null), true);
  });

  it("never fires on a Get Pro / sign-in CTA elsewhere (upsell modal, promo strip)", () => {
    assert.equal(isAdFreeClick("/movie-info", el(true)), true);
  });

  it("still fires for ordinary clicks on content pages", () => {
    assert.equal(isAdFreeClick("/movie-info", el(false)), false);
    assert.equal(isAdFreeClick("/", null), false);
    assert.equal(isAdFreeClick("/", { closest: undefined }), false);
  });

  it("matches the CTA links and buttons the site renders", () => {
    assert.match(CHECKOUT_CTA_SELECTOR, /a\[href\^="\/payments\/plans"\]/);
    assert.match(CHECKOUT_CTA_SELECTOR, /a\[href\^="\/auth\/"\]/);
    assert.match(CHECKOUT_CTA_SELECTOR, /\[data-checkout-cta\]/);
  });
});

describe("expired session keeps the checkout return", () => {
  it("sends the user back to plans with autoCheckout after login", () => {
    const href = expiredSessionLoginHref(
      "/payments/plans",
      "?autoCheckout=1&checkout_origin=login",
    );
    assert.equal(
      href,
      "/auth/login?redirect=%2Fpayments%2Fplans%3FautoCheckout%3D1%26checkout_origin%3Dlogin",
    );
    assert.equal(
      new URLSearchParams(href.split("?")[1]).get("redirect"),
      "/payments/plans?autoCheckout=1&checkout_origin=login",
    );
  });

  it("keeps any in-app page, and adds nothing on auth pages or odd paths", () => {
    assert.equal(
      expiredSessionLoginHref("/watchlist", ""),
      "/auth/login?redirect=%2Fwatchlist",
    );
    assert.equal(expiredSessionLoginHref("/auth/login", "?redirect=x"), "/auth/login");
    assert.equal(expiredSessionLoginHref("//evil.example", ""), "/auth/login");
    assert.equal(expiredSessionLoginHref("", ""), "/auth/login");
  });
});
