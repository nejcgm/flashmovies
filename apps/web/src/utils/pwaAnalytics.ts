import type { KeyValueStorage } from "./pwaInstall.ts";

export const PWA_LAUNCH_SESSION_KEY = "fm_pwa_launch_tracked";

export const PWA_PROMPT_SHOWN = "pwa_prompt_shown";
export const PWA_PROMPT_ACCEPTED = "pwa_prompt_accepted";
export const PWA_PROMPT_DISMISSED = "pwa_prompt_dismissed";
export const PWA_INSTALLED = "pwa_installed";
export const PWA_LAUNCH = "pwa_launch";
export const CONTINUE_WATCHING_SHOWN = "continue_watching_shown";
export const CONTINUE_WATCHING_CLICK = "continue_watching_click";

function gtag(...args: unknown[]): boolean {
  if (typeof window === "undefined") return false;
  const fn = (window as Window & { gtag?: (...parts: unknown[]) => void }).gtag;
  if (typeof fn !== "function") return false;
  fn(...args);
  return true;
}

/** Where the install prompt came from: the auto banner or the menu's Install app entry. */
export type PwaPromptSource = "banner" | "menu";

export function trackPwaPromptShown(
  variant: "chromium" | "ios",
  source: PwaPromptSource = "banner",
): boolean {
  return gtag("event", PWA_PROMPT_SHOWN, { prompt_variant: variant, prompt_source: source });
}

export function trackPwaPromptAccepted(
  variant: "chromium" | "ios",
  source: PwaPromptSource = "banner",
): boolean {
  return gtag("event", PWA_PROMPT_ACCEPTED, { prompt_variant: variant, prompt_source: source });
}

export function trackPwaPromptDismissed(
  variant: "chromium" | "ios",
  source: PwaPromptSource = "banner",
): boolean {
  return gtag("event", PWA_PROMPT_DISMISSED, { prompt_variant: variant, prompt_source: source });
}

export function trackPwaInstalled(): boolean {
  return gtag("event", PWA_INSTALLED);
}

/** Once per browser session, and only for a standalone launch. */
export function trackPwaLaunch(standalone: boolean, session: KeyValueStorage | null): boolean {
  if (!standalone || !session) return false;
  try {
    if (session.getItem(PWA_LAUNCH_SESSION_KEY) === "1") return false;
  } catch {
    return false;
  }
  const sent = gtag("event", PWA_LAUNCH);
  if (!sent) return false;
  try {
    session.setItem(PWA_LAUNCH_SESSION_KEY, "1");
  } catch {
    // The hit was sent. A later call may send it again if storage failed.
  }
  return true;
}

export function trackContinueWatchingShown(count: number): boolean {
  if (!Number.isFinite(count) || count <= 0) return false;
  return gtag("event", CONTINUE_WATCHING_SHOWN, { count });
}

export function trackContinueWatchingClick(input: {
  id: string;
  type: string;
  position: number;
}): boolean {
  return gtag("event", CONTINUE_WATCHING_CLICK, {
    item_id: input.id,
    item_type: input.type,
    position: input.position,
  });
}
