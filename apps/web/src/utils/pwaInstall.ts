export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const PWA_VISIT_COUNT_KEY = "fm_pwa_visit_count";
export const PWA_VISIT_SESSION_KEY = "fm_pwa_visit_session";
export const PWA_DISMISS_KEY = "fm_pwa_prompt_dismissed_at";
export const PWA_WATCHED_KEY = "fm_pwa_started_watching";
export const PWA_DISMISS_MS = 14 * 24 * 60 * 60 * 1000;
export const PWA_WATCHED_EVENT = "flashmovies:watched";
export const PWA_INSTALLED_EVENT = "flashmovies:appinstalled";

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
  visitCount: number;
  startedWatching: boolean;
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

export function readVisitCount(storage: KeyValueStorage): number {
  const value = Number(storage.getItem(PWA_VISIT_COUNT_KEY));
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

export function noteVisit(local: KeyValueStorage, session: KeyValueStorage | null): number {
  const current = readVisitCount(local);
  if (session) {
    try {
      if (session.getItem(PWA_VISIT_SESSION_KEY) === "1") return current;
      session.setItem(PWA_VISIT_SESSION_KEY, "1");
    } catch {
      // Count this call when session storage is blocked.
    }
  }
  const next = current + 1;
  try {
    local.setItem(PWA_VISIT_COUNT_KEY, String(next));
  } catch {
    return current;
  }
  return next;
}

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

export function hasStartedWatching(storage: KeyValueStorage): boolean {
  return storage.getItem(PWA_WATCHED_KEY) === "1";
}

export function markStartedWatching(storage: KeyValueStorage): void {
  storage.setItem(PWA_WATCHED_KEY, "1");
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
 * Show only after a later visit or after playback starts.
 * Chromium needs a deferred beforeinstallprompt. iOS Safari gets instructions.
 * Standalone and a dismiss newer than 14 days stay hidden.
 */
export function canShowPwaPrompt(input: PwaPromptInput): PwaPromptVariant | null {
  if (input.standalone) return null;
  if (isDismissActive(input.dismissedAt, input.now)) return null;
  const eligible = input.visitCount >= 2 || input.startedWatching;
  if (!eligible) return null;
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

export function onBeforeInstallPrompt(event: BeforeInstallPromptEventLike): void {
  event.preventDefault();
  deferredPrompt = event;
  promptListeners.forEach((listener) => listener());
}

export function clearDeferredInstallPrompt(): void {
  deferredPrompt = null;
}

export async function acceptDeferredInstallPrompt(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const event = deferredPrompt;
  if (!event) return "unavailable";
  deferredPrompt = null;
  try {
    await event.prompt();
    const choice = await event.userChoice;
    return choice.outcome === "accepted" ? "accepted" : "dismissed";
  } catch {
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

export function markStartedWatchingInBrowser(): void {
  const storage = browserLocalStorage();
  if (!storage) return;
  markStartedWatching(storage);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(PWA_WATCHED_EVENT));
  }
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
