import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { PopupCloseButton } from "../common/PopupCloseButton";
import {
  PWA_INSTALL_COPY,
  PWA_INSTALLED_EVENT,
  PWA_SHOW_IOS_INSTRUCTIONS_EVENT,
  acceptDeferredInstallPrompt,
  browserLocalStorage,
  browserSessionStorage,
  canShowPwaPrompt,
  detectBrowserPwaPlatform,
  getDeferredInstallPrompt,
  isStandaloneInBrowser,
  readDismissedAt,
  rememberDismiss,
  subscribeInstallPrompt,
  type PwaPromptVariant,
} from "../../utils/pwaInstall.ts";
import {
  trackPwaInstalled,
  trackPwaLaunch,
  trackPwaPromptAccepted,
  trackPwaPromptDismissed,
  trackPwaPromptShown,
  type PwaPromptSource,
} from "../../utils/pwaAnalytics.ts";
import { isCheckoutPath } from "../../utils/checkoutPath.ts";

interface OpenPrompt {
  variant: PwaPromptVariant;
  source: PwaPromptSource;
  /** New id per opening, so each one sends a single pwa_prompt_shown. */
  id: number;
}

let nextPromptId = 1;

export function PwaInstallPrompt() {
  const { pathname } = useLocation();
  const [prompt, setPrompt] = useState<OpenPrompt | null>(null);
  const [pending, setPending] = useState(false);
  const shownId = useRef<number | null>(null);

  useEffect(() => {
    const local = browserLocalStorage();
    const session = browserSessionStorage();
    if (!local) return;
    const standalone = isStandaloneInBrowser();
    if (standalone) trackPwaLaunch(true, session);
    const platform = detectBrowserPwaPlatform();

    const sync = () => {
      const decision = canShowPwaPrompt({
        dismissedAt: readDismissedAt(local),
        now: Date.now(),
        standalone,
        platform,
        hasDeferredPrompt: getDeferredInstallPrompt() !== null,
      });
      setPrompt((prev) => {
        // A prompt the user opened from the menu stays until they close it.
        if (prev?.source === "menu") return prev;
        if (!decision) return null;
        if (prev && prev.variant === decision) return prev;
        return { variant: decision, source: "banner", id: nextPromptId++ };
      });
    };

    sync();
    const unsubscribe = subscribeInstallPrompt(sync);
    const onShowIos = () => {
      if (standalone || platform !== "ios") return;
      setPrompt({ variant: "ios", source: "menu", id: nextPromptId++ });
    };
    const onInstalled = () => {
      trackPwaInstalled();
      setPrompt(null);
    };
    window.addEventListener(PWA_SHOW_IOS_INSTRUCTIONS_EVENT, onShowIos);
    window.addEventListener(PWA_INSTALLED_EVENT, onInstalled);
    return () => {
      unsubscribe();
      window.removeEventListener(PWA_SHOW_IOS_INSTRUCTIONS_EVENT, onShowIos);
      window.removeEventListener(PWA_INSTALLED_EVENT, onInstalled);
    };
  }, []);

  // The automatic banner covers the plans CTA and the register button on
  // phones. It waits until the user leaves the checkout path. The menu's
  // Install app entry still opens it anywhere.
  const hiddenOnCheckout =
    prompt?.source === "banner" && isCheckoutPath(pathname);

  useEffect(() => {
    if (!prompt || hiddenOnCheckout || shownId.current === prompt.id) return;
    if (trackPwaPromptShown(prompt.variant, prompt.source)) shownId.current = prompt.id;
  }, [prompt, hiddenOnCheckout]);

  if (!prompt || hiddenOnCheckout) return null;
  const { variant, source } = prompt;
  const copy = PWA_INSTALL_COPY[variant];

  const onDismiss = () => {
    const local = browserLocalStorage();
    if (local) rememberDismiss(local, Date.now());
    trackPwaPromptDismissed(variant, source);
    setPrompt(null);
  };

  const onAccept = () => {
    if (pending) return;
    setPending(true);
    void acceptDeferredInstallPrompt().then((outcome) => {
      if (outcome === "accepted") {
        trackPwaPromptAccepted(variant, source);
        setPrompt(null);
      } else if (outcome === "dismissed") {
        const local = browserLocalStorage();
        if (local) rememberDismiss(local, Date.now());
        trackPwaPromptDismissed(variant, source);
        setPrompt(null);
      }
      setPending(false);
    });
  };

  return (
    <aside
      aria-labelledby="pwa-install-title"
      className="fixed inset-x-0 bottom-0 z-[80] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-6"
    >
      <div className="relative mx-auto flex w-full max-w-[1250px] flex-col gap-3 rounded-xl border border-[#f5c518] bg-[#1A1A1A] p-4 pr-12 text-white shadow-lg shadow-black/40 sm:flex-row sm:items-center sm:justify-between">
        <PopupCloseButton onClick={onDismiss} />
        <div className="min-w-0">
          <p id="pwa-install-title" className="font-roboto text-base font-bold text-[#f5c518] sm:text-lg">
            {copy.title}
          </p>
          <p className="mt-1 text-sm text-white/90">{copy.body}</p>
        </div>
        {variant === "chromium" ? (
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={onAccept}
              disabled={pending}
              className="rounded-lg bg-[#f5c518] px-4 py-2 text-sm font-semibold text-black hover:bg-[#e6b800] disabled:opacity-60"
            >
              {PWA_INSTALL_COPY.chromium.accept}
            </button>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
