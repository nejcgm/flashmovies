import { useEffect, useRef, useState } from "react";
import {
  PWA_INSTALL_COPY,
  PWA_INSTALLED_EVENT,
  PWA_WATCHED_EVENT,
  acceptDeferredInstallPrompt,
  browserLocalStorage,
  browserSessionStorage,
  canShowPwaPrompt,
  detectPwaPlatform,
  getDeferredInstallPrompt,
  hasStartedWatching,
  isStandaloneDisplay,
  noteVisit,
  readDismissedAt,
  readVisitCount,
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
} from "../../utils/pwaAnalytics.ts";

function standaloneNow(): boolean {
  try {
    const displayMode = window.matchMedia?.("(display-mode: standalone)").matches === true;
    const navigatorStandalone =
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    return isStandaloneDisplay({
      displayModeStandalone: displayMode,
      navigatorStandalone,
    });
  } catch {
    return false;
  }
}

export function PwaInstallPrompt() {
  const [variant, setVariant] = useState<PwaPromptVariant | null>(null);
  const [pending, setPending] = useState(false);
  const shownVariant = useRef<PwaPromptVariant | null>(null);

  useEffect(() => {
    const local = browserLocalStorage();
    const session = browserSessionStorage();
    if (!local) return;
    const standalone = standaloneNow();
    if (standalone) trackPwaLaunch(true, session);
    noteVisit(local, session);

    const sync = () => {
      const decision = canShowPwaPrompt({
        visitCount: readVisitCount(local),
        startedWatching: hasStartedWatching(local),
        dismissedAt: readDismissedAt(local),
        now: Date.now(),
        standalone,
        platform: detectPwaPlatform({
          userAgent: navigator.userAgent,
          platform: navigator.platform,
          maxTouchPoints: navigator.maxTouchPoints,
        }),
        hasDeferredPrompt: getDeferredInstallPrompt() !== null,
      });
      setVariant(decision);
    };

    sync();
    const unsubscribe = subscribeInstallPrompt(sync);
    const onWatched = () => sync();
    const onInstalled = () => {
      trackPwaInstalled();
      setVariant(null);
    };
    window.addEventListener(PWA_WATCHED_EVENT, onWatched);
    window.addEventListener(PWA_INSTALLED_EVENT, onInstalled);
    return () => {
      unsubscribe();
      window.removeEventListener(PWA_WATCHED_EVENT, onWatched);
      window.removeEventListener(PWA_INSTALLED_EVENT, onInstalled);
    };
  }, []);

  useEffect(() => {
    if (!variant || shownVariant.current === variant) return;
    if (trackPwaPromptShown(variant)) shownVariant.current = variant;
  }, [variant]);

  if (!variant) return null;
  const copy = PWA_INSTALL_COPY[variant];

  const onDismiss = () => {
    const local = browserLocalStorage();
    if (local) rememberDismiss(local, Date.now());
    trackPwaPromptDismissed(variant);
    setVariant(null);
  };

  const onAccept = () => {
    if (pending) return;
    setPending(true);
    void acceptDeferredInstallPrompt().then((outcome) => {
      if (outcome === "accepted") {
        trackPwaPromptAccepted(variant);
        setVariant(null);
      } else if (outcome === "dismissed") {
        const local = browserLocalStorage();
        if (local) rememberDismiss(local, Date.now());
        trackPwaPromptDismissed(variant);
        setVariant(null);
      }
      setPending(false);
    });
  };

  return (
    <aside
      aria-labelledby="pwa-install-title"
      className="fixed inset-x-0 bottom-0 z-[80] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-6"
    >
      <div className="mx-auto flex w-full max-w-[1250px] flex-col gap-3 rounded-xl border border-[#f5c518] bg-[#1A1A1A] p-4 text-white shadow-lg shadow-black/40 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p id="pwa-install-title" className="font-roboto text-base font-bold text-[#f5c518] sm:text-lg">
            {copy.title}
          </p>
          <p className="mt-1 text-sm text-white/90">{copy.body}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          {variant === "chromium" ? (
            <button
              type="button"
              onClick={onAccept}
              disabled={pending}
              className="rounded-lg bg-[#f5c518] px-4 py-2 text-sm font-semibold text-black hover:bg-[#e6b800] disabled:opacity-60"
            >
              {PWA_INSTALL_COPY.chromium.accept}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-lg border border-white/20 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10"
          >
            {copy.dismiss}
          </button>
        </div>
      </div>
    </aside>
  );
}
