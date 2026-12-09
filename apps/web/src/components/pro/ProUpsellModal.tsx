import ReactDOM from 'react-dom';
import { Link } from 'react-router-dom';
import { isAuthenticated } from '../../client/auth';
import { PRO_COMPARE_AT, PRO_PRICE, PLANS_AUTO_CHECKOUT_REGISTER } from '../../config/proCheckoutPaths';
import { trackPlanCtaClick, trackPlansAuthIntent } from '../../utils/analytics';
import type { ProUpsellReason } from '../../interfaces/analytics/index.ts';
import { StripeBuyButton } from "../payments";
import { PopupCloseButton } from "../common/PopupCloseButton";

interface ProUpsellModalProps {
  open: boolean;
  reason: ProUpsellReason;
  onClose: () => void;
}

const copyByReason: Record<
  ProUpsellReason,
  { title: string; subtitle: string }
> = {
  premium_server: {
    title: 'Premium server is Pro-only',
    subtitle: 'Ad-free playback and best quality — unlock with Pro.',
  },
  ad_redirect: {
    title: 'Tired of ads?',
    subtitle: 'Watch ad-free forever with a one-time Pro upgrade.',
  },
  watchlist: {
    title: 'Save titles with Pro',
    subtitle: 'Build your personal watchlist with a one-time Pro upgrade.',
  },
  trending_today: {
    title: 'Trending Today is Pro-only',
    subtitle: 'See what is hot right now with a one-time Pro upgrade.',
  },
};

export function ProUpsellModal({
  open,
  reason,
  onClose,
}: ProUpsellModalProps) {
  if (!open) return null;

  const { title, subtitle } = copyByReason[reason];
  const loggedIn = isAuthenticated();
  const loginRedirect = encodeURIComponent(
    `${window.location.pathname}${window.location.search}`,
  );

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pro-upsell-title"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md rounded-xl border border-[#f5c518]/35 bg-[#1a1a1a] p-6 shadow-2xl shadow-black/50"
        onClick={(e) => e.stopPropagation()}
      >
        <PopupCloseButton onClick={onClose} />

        <h2
          id="pro-upsell-title"
          className="pr-8 text-xl font-bold text-white sm:text-2xl"
        >
          {title}
        </h2>
        <p className="mt-2 text-sm text-gray-400">{subtitle}</p>

        <div className="mt-5 flex flex-wrap items-end gap-3">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
              Was
            </span>
            <span className="ml-2 text-lg font-bold tabular-nums text-gray-400 line-through decoration-red-500/80">
              ${PRO_COMPARE_AT.toFixed(2)}
            </span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-3xl font-bold tabular-nums text-[#f5c518]">
              ${PRO_PRICE.toFixed(2)}
            </span>
            <span className="text-sm text-gray-400">lifetime</span>
          </div>
        </div>

        <p className="mt-3 text-xs text-gray-500">
          One-time payment, not a subscription.
        </p>

        <div className="mt-6 space-y-3">
          {loggedIn ? (
            <div
              onClickCapture={() =>
                trackPlanCtaClick({ location: 'upsell_modal', cta: 'get_pro' })
              }
            >
              <StripeBuyButton className="w-full" />
            </div>
          ) : (
            <>
              <Link
                to={`/auth/register?redirect=${PLANS_AUTO_CHECKOUT_REGISTER}`}
                className="block w-full rounded-lg bg-[#f5c518] py-3 px-4 text-center font-semibold text-black transition-colors hover:bg-yellow-600"
                onClick={() => {
                  trackPlanCtaClick({ location: 'upsell_modal', cta: 'get_pro' });
                  trackPlansAuthIntent('register');
                  onClose();
                }}
              >
                Get Pro — ${PRO_PRICE.toFixed(2)} lifetime
              </Link>
              <Link
                to={`/auth/login?redirect=${loginRedirect}`}
                className="block w-full rounded-lg border border-white/20 py-3 px-4 text-center font-semibold text-white transition-colors hover:bg-white/10"
                onClick={() => {
                  trackPlanCtaClick({ location: 'upsell_modal', cta: 'sign_in' });
                  trackPlansAuthIntent('login');
                  onClose();
                }}
              >
                Log in
              </Link>
              <p className="text-center text-xs text-gray-500">
                Create a free account — checkout takes about 30 seconds.
              </p>
            </>
          )}

          <Link
            to="/payments/plans"
            className="block text-center text-sm text-[#f5c518] hover:underline"
            onClick={() => {
              trackPlanCtaClick({ location: 'upsell_modal', cta: 'compare_plans' });
              onClose();
            }}
          >
            Compare all plans
          </Link>
        </div>
      </div>
    </div>,
    document.body,
  );
};

