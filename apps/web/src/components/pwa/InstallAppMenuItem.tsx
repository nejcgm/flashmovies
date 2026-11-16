import { useEffect, useState } from "react";
import {
  PWA_INSTALLED_EVENT,
  acceptDeferredInstallPrompt,
  browserLocalStorage,
  detectBrowserPwaPlatform,
  getDeferredInstallPrompt,
  installMenuAction,
  isStandaloneInBrowser,
  rememberDismiss,
  requestIosInstallInstructions,
  subscribeInstallPrompt,
  type PwaPromptVariant,
} from "../../utils/pwaInstall.ts";
import {
  trackPwaPromptAccepted,
  trackPwaPromptDismissed,
  trackPwaPromptShown,
} from "../../utils/pwaAnalytics.ts";

export const INSTALL_APP_MENU_LABEL = "Install app";

function currentAction(): PwaPromptVariant | null {
  return installMenuAction({
    standalone: isStandaloneInBrowser(),
    platform: detectBrowserPwaPlatform(),
    hasDeferredPrompt: getDeferredInstallPrompt() !== null,
  });
}

/** What the menu's Install app entry would do right now, or null to hide it. */
export function useInstallMenuAction(): PwaPromptVariant | null {
  const [action, setAction] = useState<PwaPromptVariant | null>(() => currentAction());

  useEffect(() => {
    const sync = () => setAction(currentAction());
    sync();
    const unsubscribe = subscribeInstallPrompt(sync);
    const onInstalled = () => setAction(null);
    window.addEventListener(PWA_INSTALLED_EVENT, onInstalled);
    return () => {
      unsubscribe();
      window.removeEventListener(PWA_INSTALLED_EVENT, onInstalled);
    };
  }, []);

  return action;
}

interface InstallAppMenuItemProps {
  action: PwaPromptVariant;
  className: string;
  /** Closes the menu. */
  onDone: () => void;
}

/**
 * Menu entry that stays available after the banner is dismissed.
 * Chromium: opens the browser's install dialog. iOS Safari: opens the Share
 * instructions banner. The caller hides it when useInstallMenuAction is null.
 */
export function InstallAppMenuItem({ action, className, onDone }: InstallAppMenuItemProps) {

  const onClick = () => {
    if (action === "ios") {
      requestIosInstallInstructions();
      onDone();
      return;
    }
    trackPwaPromptShown("chromium", "menu");
    void acceptDeferredInstallPrompt().then((outcome) => {
      if (outcome === "accepted") {
        trackPwaPromptAccepted("chromium", "menu");
      } else if (outcome === "dismissed") {
        const local = browserLocalStorage();
        if (local) rememberDismiss(local, Date.now());
        trackPwaPromptDismissed("chromium", "menu");
      }
    });
    onDone();
  };

  return (
    <button type="button" onClick={onClick} className={className}>
      {INSTALL_APP_MENU_LABEL}
    </button>
  );
}
