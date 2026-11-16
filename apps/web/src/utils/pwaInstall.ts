export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const PWA_DISMISS_KEY = "fm_pwa_prompt_dismissed_at";
export const PWA_DISMISS_MS = 3 * 24 * 60 * 60 * 1000;
export const PWA_INSTALLED_EVENT = "flashmovies:appinstalled";
/** Menu asks the banner to show the iOS Share instructions, cooldown or not. */
export const PWA_SHOW_IOS_INSTRUCTIONS_EVENT = "flashmovies:showiosinstall";

export type PwaPlatform = "ios" | "chromium" | "other";
export type PwaPromptVariant = "ios" | "chromium";

export const PWA_INSTALL_COPY = {
  chromium: {
    title: "Install Flash Movies",
    body: "Add Flash Movies to your home screen.",
    accept: "Install",
    dismiss: "Not now",
  },
  ios: {
    title: "Add to Home Screen",
    body: "Tap Share, then Add to Home Screen.",
    dismiss: "Not now",
  },
} as const;

export interface PwaPromptInput {
  dismissedAt: number | null;
  now: number;
  standalone: boolean;
  platform: PwaPlatform;
  hasDeferredPrompt: boolean;
}

export interface BeforeInstallPromptEventLike {
  preventDefault(): void;
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferredPrompt: BeforeInstallPromptEventLike | null = null;
const promptListeners = new Set<() => void>();

export function readDismissedAt(storage: KeyValueStorage): number | null {
  const raw = storage.getItem(PWA_DISMISS_KEY);
  if (!raw) return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  return value;
}

export function rememberDismiss(storage: KeyValueStorage, now: number): void {
  storage.setItem(PWA_DISMISS_KEY, String(now));
}

export function isDismissActive(dismissedAt: number | null, now: number): boolean {
  if (dismissedAt === null || !Number.isFinite(dismissedAt) || !Number.isFinite(now)) return false;
  return now - dismissedAt < PWA_DISMISS_MS;
}

export function detectPwaPlatform(input: {
  userAgent?: string | null;
  platform?: string | null;
  maxTouchPoints?: number | null;
}): PwaPlatform {
  const ua = input.userAgent || "";
  const platform = input.platform || "";
  const touch = input.maxTouchPoints || 0;
  const iosDevice = /iPad|iPhone|iPod/i.test(ua) || (platform === "MacIntel" && touch > 1);
  const safari =
    /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|Chrome|Android/i.test(ua);
  if (iosDevice && safari) return "ios";
  if (/Chrome|Chromium|Edg\/|SamsungBrowser|OPR\//i.test(ua) && !/CriOS|EdgiOS|FxiOS/i.test(ua)) {
    return "chromium";
  }
  return "other";
}

export function isStandaloneDisplay(input: {
  displayModeStandalone: boolean;
  navigatorStandalone?: boolean;
}): boolean {
  return input.displayModeStandalone || input.navigatorStandalone === true;
}

/**
 * Auto banner, from the first visit.
 * Chromium needs a deferred beforeinstallprompt. iOS Safari gets instructions.
 * Standalone and a dismiss newer than 3 days stay hidden.
 */
export function canShowPwaPrompt(input: PwaPromptInput): PwaPromptVariant | null {
  if (isDismissActive(input.dismissedAt, input.now)) return null;
  return installMenuAction(input);
}

/**
 * The menu's Install app entry. The dismiss cooldown does not apply here.
 * Hidden when standalone, and when the browser has no install path yet
 * (Firefox, in-app browsers, Chromium before beforeinstallprompt).
 */
export function installMenuAction(input: {
  standalone: boolean;
  platform: PwaPlatform;
  hasDeferredPrompt: boolean;
}): PwaPromptVariant | null {
  if (input.standalone) return null;
  if (input.platform === "ios") return "ios";
  if (input.platform === "chromium" && input.hasDeferredPrompt) return "chromium";
  return null;
}

export function getDeferredInstallPrompt(): BeforeInstallPromptEventLike | null {
  return deferredPrompt;
}

export function subscribeInstallPrompt(listener: () => void): () => void {
  promptListeners.add(listener);
  return () => {
    promptListeners.delete(listener);
  };
}

function notifyInstallPrompt(): void {
  promptListeners.forEach((listener) => listener());
}

export function onBeforeInstallPrompt(event: BeforeInstallPromptEventLike): void {
  event.preventDefault();
  deferredPrompt = event;
  notifyInstallPrompt();
}

export function clearDeferredInstallPrompt(): void {
  if (!deferredPrompt) return;
  deferredPrompt = null;
  notifyInstallPrompt();
}

export async function acceptDeferredInstallPrompt(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const event = deferredPrompt;
  if (!event) return "unavailable";
  deferredPrompt = null;
  try {
    // prompt() is called before the first await, inside the click's user gesture.
    const shown = event.prompt();
    notifyInstallPrompt();
    await shown;
    const choice = await event.userChoice;
    return choice.outcome === "accepted" ? "accepted" : "dismissed";
  } catch {
    notifyInstallPrompt();
    return "unavailable";
  }
}

export function resetInstallPromptState(): void {
  deferredPrompt = null;
  promptListeners.clear();
}

function browserStorage(kind: "localStorage" | "sessionStorage"): KeyValueStorage | null {
  try {
    if (typeof window === "undefined") return null;
    return window[kind];
  } catch {
    return null;
  }
}

export function browserLocalStorage(): KeyValueStorage | null {
  return browserStorage("localStorage");
}

export function browserSessionStorage(): KeyValueStorage | null {
  return browserStorage("sessionStorage");
}

export function detectBrowserPwaPlatform(): PwaPlatform {
  if (typeof navigator === "undefined") return "other";
  return detectPwaPlatform({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
  });
}

export function isStandaloneInBrowser(): boolean {
  try {
    const displayMode = window.matchMedia?.("(display-mode: standalone)").matches === true;
    const navigatorStandalone =
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    return isStandaloneDisplay({ displayModeStandalone: displayMode, navigatorStandalone });
  } catch {
    return false;
  }
}

/** Menu entry on iOS: open the Share instructions banner. */
export function requestIosInstallInstructions(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(PWA_SHOW_IOS_INSTRUCTIONS_EVENT));
}

let captureInstalled = false;

export function captureBeforeInstallPrompt(): void {
  if (captureInstalled || typeof window === "undefined") return;
  captureInstalled = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    onBeforeInstallPrompt(event as unknown as BeforeInstallPromptEventLike);
  });
  window.addEventListener("appinstalled", () => {
    clearDeferredInstallPrompt();
    window.dispatchEvent(new Event(PWA_INSTALLED_EVENT));
  });
}
