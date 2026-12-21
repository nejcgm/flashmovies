import { useState, useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { CheckoutSource } from "../../interfaces/analytics/index.ts";
import type { SubscriptionStatus } from "../../interfaces/user/index.ts";
import {
  PLANS_AUTO_CHECKOUT_LOGIN,
  PLANS_AUTO_CHECKOUT_REGISTER,
  PRO_COMPARE_AT,
  PRO_PRICE,
} from "../../config/proCheckoutPaths";
import {
  hasRecordedPurchase,
  markPurchaseRecorded,
  plansPaywallReasonFromSearch,
  trackBeginCheckout,
  trackCheckoutError,
  trackCheckoutRetry,
  trackPaywallShown,
  trackPlanCtaClick,
  trackPlansAuthIntent,
  trackPurchase,
  trackViewItem,
} from "../../utils/analytics";
import { csTagPage } from "../../SEO";
import { PageHeader } from "../../components/common";
import { PaymentStatus, PlanCard } from "../../components/payments";
import { Spinner } from "../../components";
import { isAuthenticated } from "../../client/auth";
import { getSubscriptionStatus } from "../../client/user";
import {
  createCheckoutSession,
  verifyCheckoutPurchase,
} from "../../client/payments";
import { useUser } from "../../context/UserContext";
import {
  CHECKOUT_RETRY_LABEL,
  CHECKOUT_START_ERROR_MESSAGE,
  checkoutSourceFromOrigin,
  idlePlansCheckout,
  runPlansCheckout,
  type PlansCheckoutKind,
  type PlansCheckoutState,
} from "./plansCheckout";
import {
  checkoutSessionIdFromSearch,
  checkoutSessionKind,
  settleCheckoutReturn,
} from "./purchaseReturn";

export function PlansPage() {
  useEffect(() => {
    csTagPage("Pricing - Plans");
    trackViewItem();
  }, []);
  const { refreshUser } = useUser();
  const [searchParams, setSearchParams] = useSearchParams();
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [isPro, setIsPro] = useState(false);
  const [subscription, setSubscription] = useState<SubscriptionStatus | null>(
    null
  );
  const [paymentStatus, setPaymentStatus] = useState<{
    status: "success" | "error" | "processing";
    message: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [checkoutUi, setCheckoutUi] = useState<PlansCheckoutState>(
    idlePlansCheckout()
  );
  const checkoutSession = useRef<PlansCheckoutState>(idlePlansCheckout());
  // One verification + purchase per session id per page, even if the
  // effect re-runs before the URL is cleared.
  const settledReturn = useRef<string | null>(null);
  const autoCheckoutStarted = useRef(false);
  const paywallShown = useRef(false);
  // Capture before checkout-return / autoCheckout effects clear the query.
  const incomingPaywallReason = useRef(
    plansPaywallReasonFromSearch(searchParams.toString()),
  );

  const runCheckout = (source: CheckoutSource, kind: PlansCheckoutKind) =>
    runPlansCheckout(checkoutSession, {
      source,
      kind,
      createCheckout: () => createCheckoutSession("pro_lifetime"),
      onState: setCheckoutUi,
      onBegin: (checkoutSource) =>
        trackBeginCheckout("pro_lifetime", checkoutSource),
      onRetry: (checkoutSource) =>
        trackCheckoutRetry("pro_lifetime", checkoutSource),
      onError: (errorCode, errorMessage, err) => {
        console.error("Checkout error:", err);
        trackCheckoutError(errorCode, errorMessage);
      },
      redirect: (url) => {
        window.location.href = url;
      },
    });

  useEffect(() => {
    const checkStatus = async () => {
      const authenticated = isAuthenticated();
      setIsLoggedIn(authenticated);

      if (authenticated) {
        try {
          const status = await getSubscriptionStatus();
          setSubscription(status);
          setIsPro(status.isPro);

          if (
            !autoCheckoutStarted.current &&
            !status.isPro &&
            searchParams.get("autoCheckout") === "1"
          ) {
            autoCheckoutStarted.current = true;
            const checkoutSource = checkoutSourceFromOrigin(
              searchParams.get("checkout_origin")
            );
            setSearchParams({}, { replace: true });
            await runCheckout(checkoutSource, "initial");
            if (checkoutSession.current.pending) return;
          }
        } catch (err) {
          console.error("Failed to get subscription status:", err);
        }
      }

      setLoading(false);
    };

    checkStatus();
  }, []);

  useEffect(() => {
    const sessionId = checkoutSessionIdFromSearch(searchParams.toString());
    const paymentSuccess = searchParams.get("payment") === "success";
    if (!sessionId && !paymentSuccess) return;

    const clearReturnParams = () => setSearchParams({}, { replace: true });
    if (sessionId && checkoutSessionKind(sessionId) === "invalid") {
      // Not a Stripe session (e.g. a `...` placeholder): no success state,
      // no purchase.
      clearReturnParams();
      return;
    }

    setPaymentStatus({
      status: "success",
      message:
        "Payment successful! Your account has been upgraded to Pro. Enjoy premium streaming!",
    });
    setIsPro(true);
    refreshUser();

    if (!sessionId) {
      clearReturnParams();
      return;
    }
    if (settledReturn.current === sessionId) return;
    settledReturn.current = sessionId;

    void settleCheckoutReturn(sessionId, {
      isAuthenticated,
      hasRecorded: (id) => hasRecordedPurchase(id),
      markRecorded: (id) => markPurchaseRecorded(id),
      verify: verifyCheckoutPurchase,
      track: (transactionId, purchase) =>
        trackPurchase(transactionId, undefined, purchase),
      clear: clearReturnParams,
    });
  }, [searchParams, setSearchParams, refreshUser]);

  useEffect(() => {
    if (loading || isPro || paywallShown.current) return;
    paywallShown.current = true;
    trackPaywallShown({
      location: "plans_page",
      reason: incomingPaywallReason.current,
    });
  }, [loading, isPro]);

  const lifetimeFeatures = [
    { text: "No site ads, pop-ups, or ad redirects", included: true, emphasized: true },
    { text: "Premium streaming servers", included: true },
    { text: "Full reviews on movie and TV pages", included: true },
    { text: "Save titles to your watchlist", included: true },
    { text: "Today's trending movies and shows", included: true },
    {
      text: `One-time $${PRO_PRICE.toFixed(2)} payment — not a subscription`,
      included: true,
    },
  ];

  const freeFeatures = [
    { text: "Movies and TV on standard servers", included: true },
    { text: "Ad-supported browsing, with pop-ups and redirects", included: true },
    { text: "Short review previews", included: true },
    { text: "No site ads, pop-ups, or ad redirects", included: false },
    { text: "Premium servers", included: false },
    { text: "Full reviews", included: false },
    { text: "Watchlist", included: false },
    { text: "Today's trending list", included: false },
  ];

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="min-h-screen py-12 px-4">
      <div className="max-w-5xl mx-auto">
        <PageHeader
          title="Choose Your Plan"
          subtitle={`One-time $${PRO_PRICE.toFixed(2)}. No site ads or pop-ups, premium servers, and full reviews.`}
        />

        {paymentStatus && (
          <div className="mb-8 max-w-md mx-auto">
            <PaymentStatus
              status={paymentStatus.status}
              message={paymentStatus.message}
              onDismiss={() => setPaymentStatus(null)}
            />
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-6 lg:gap-8 max-w-3xl mx-auto">
          <div className="order-2 md:order-1 h-full">
            <PlanCard
              name="Free"
              price={0}
              description="Basic access with ads"
              features={freeFeatures}
            >
              {!isPro ? (
                <div className="text-center py-3 text-gray-400 border border-gray-700 rounded-lg">
                  Current Plan
                </div>
              ) : (
                <div className="text-center py-3 text-gray-500 border border-gray-800 rounded-lg bg-gray-900/50">
                  Free Tier
                </div>
              )}
            </PlanCard>
          </div>

          <div className="order-1 md:order-2 h-full">
            <PlanCard
              name="Pro"
              price={PRO_PRICE}
              compareAtPrice={PRO_COMPARE_AT}
              description="Premium servers, full reviews, and no site ads"
              features={lifetimeFeatures}
              isLifetime
              highlighted={!isPro}
            >
              {isPro ? (
                <div className="space-y-3">
                  <div className="text-center py-3 text-green-400 border border-green-600 rounded-lg bg-green-900/20">
                    <span className="flex items-center justify-center gap-2">
                      <svg
                        className="w-5 h-5"
                        fill="currentColor"
                        viewBox="0 0 20 20"
                      >
                        <path
                          fillRule="evenodd"
                          d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                          clipRule="evenodd"
                        />
                      </svg>
                      Current Plan
                    </span>
                  </div>
                  {subscription?.subscription && (
                    <p className="text-center text-gray-400 text-sm">
                      {subscription.subscription.isLifetime
                        ? "Lifetime access"
                        : `Expires: ${new Date(
                            subscription.subscription.expiresAt!
                          ).toLocaleDateString()}`}
                    </p>
                  )}
                </div>
              ) : isLoggedIn ? (
                <div className="space-y-3">
                  {checkoutUi.error ? (
                    <>
                      <p
                        className="text-center py-3 text-red-400 text-sm"
                        role="alert"
                      >
                        {CHECKOUT_START_ERROR_MESSAGE}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          void runCheckout(
                            checkoutUi.source ?? "logged_in",
                            "retry"
                          );
                        }}
                        disabled={checkoutUi.pending}
                        className="w-full py-3 px-4 bg-[#f5c518] hover:bg-yellow-600 text-black 
                           font-semibold rounded-lg text-center transition-all duration-300
                           disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {CHECKOUT_RETRY_LABEL}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        trackPlanCtaClick({ location: "plans_page", cta: "get_pro" });
                        void runCheckout("logged_in", "initial");
                      }}
                      disabled={checkoutUi.pending}
                      className="w-full py-3 px-4 bg-[#f5c518] hover:bg-yellow-600 text-black 
                         font-semibold rounded-lg text-center transition-all duration-300
                         disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {checkoutUi.pending
                        ? "Starting checkout..."
                        : `Get Pro — $${PRO_PRICE.toFixed(2)}`}
                    </button>
                  )}
                  <p className="text-center text-gray-500 text-sm">
                    One-time payment, no subscription, nothing to cancel.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <Link
                    to={`/auth/register?redirect=${PLANS_AUTO_CHECKOUT_REGISTER}`}
                    className="block w-full py-3 px-4 bg-[#f5c518] hover:bg-yellow-600 text-black 
                           font-semibold rounded-lg text-center transition-all duration-300"
                    onClick={() => {
                      trackPlanCtaClick({ location: "plans_page", cta: "get_pro" });
                      trackPlansAuthIntent("register");
                    }}
                  >
                    Get Pro — ${PRO_PRICE.toFixed(2)} lifetime
                  </Link>
                  <p className="text-center text-gray-500 text-sm">
                    One-time payment, no subscription, nothing to cancel.
                  </p>
                  <p className="text-center text-gray-500 text-sm">
                    Create a free account — checkout takes about 30 seconds.
                  </p>
                  <p className="text-center text-gray-500 text-sm">
                    Already have an account?{" "}
                    <Link
                      to={`/auth/login?redirect=${PLANS_AUTO_CHECKOUT_LOGIN}`}
                      className="text-[#f5c518] hover:underline"
                      onClick={() => {
                        trackPlanCtaClick({ location: "plans_page", cta: "sign_in" });
                        trackPlansAuthIntent("login");
                      }}
                    >
                      Sign in
                    </Link>
                  </p>
                </div>
              )}
            </PlanCard>
          </div>
        </div>

        <div className="mt-12 text-center space-y-3">
          {!isPro && (
            <p className="text-gray-400 text-sm">
              You&apos;ll pay exactly ${PRO_PRICE.toFixed(2)} once at Stripe
              checkout — no renewal and nothing to cancel.
            </p>
          )}
          <p className="text-gray-500 text-sm">
            If you have purchased the pro plan and did not receive it please
            contact us at{" "}
            <a
              href="mailto:flashmovies@proton.me"
              className="text-[#f5c518] hover:underline"
            >
              flashmovies@proton.me
            </a>
          </p>
          <div className="inline-flex items-center gap-2 text-gray-500 text-sm">
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
              <path
                fillRule="evenodd"
                d="M2.166 4.999A11.954 11.954 0 0010 1.944 11.954 11.954 0 0017.834 5c.11.65.166 1.32.166 2.001 0 5.225-3.34 9.67-8 11.317C5.34 16.67 2 12.225 2 7c0-.682.057-1.35.166-2.001zm11.541 3.708a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                clipRule="evenodd"
              />
            </svg>
            <span>
              Secure payment via Stripe (Card, Apple Pay, Google Pay, and more)
            </span>
          </div>
          <p className="text-gray-500 text-sm">
            By purchasing Pro, you agree to our{" "}
            <Link
              to="/pro-plan-terms-and-conditions"
              className="text-[#f5c518] hover:underline"
            >
              Pro Plan Terms &amp; Conditions
            </Link>
          </p>
        </div>

        <div className="mt-8 text-center">
          <Link
            to="/"
            className="text-sm text-gray-500 hover:text-gray-300 transition-colors"
          >
            ← Back to Home
          </Link>
        </div>
      </div>
    </div>
  );
};

