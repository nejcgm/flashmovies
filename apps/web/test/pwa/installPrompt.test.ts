import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  PWA_DISMISS_MS,
  PWA_INSTALL_COPY,
  acceptDeferredInstallPrompt,
  canShowPwaPrompt,
  detectPwaPlatform,
  getDeferredInstallPrompt,
  hasStartedWatching,
  isDismissActive,
  isStandaloneDisplay,
  markStartedWatching,
  noteVisit,
  onBeforeInstallPrompt,
  readDismissedAt,
  rememberDismiss,
  resetInstallPromptState,
  subscribeInstallPrompt,
  type KeyValueStorage,
  type PwaPromptInput,
} from "../../src/utils/pwaInstall.ts";

function memory(initial: Record<string, string> = {}): KeyValueStorage & {
  values: Map<string, string>;
} {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
  };
}

function promptInput(overrides: Partial<PwaPromptInput> = {}): PwaPromptInput {
  return {
    visitCount: 1,
    startedWatching: false,
    dismissedAt: null,
    now: 0,
    standalone: false,
    platform: "chromium",
    hasDeferredPrompt: true,
    ...overrides,
  };
}

describe("install prompt gating", () => {
  afterEach(() => {
    resetInstallPromptState();
  });

  it("does not show on the first visit", () => {
    const local = memory();
    const visitCount = noteVisit(local, memory());
    assert.equal(visitCount, 1);
    assert.equal(canShowPwaPrompt(promptInput({ visitCount })), null);
  });

  it("does not count a refresh in the same session as another visit", () => {
    const local = memory();
    const session = memory();
    assert.equal(noteVisit(local, session), 1);
    assert.equal(noteVisit(local, session), 1);
    assert.equal(canShowPwaPrompt(promptInput({ visitCount: 1 })), null);
  });

  it("shows on the second visit when Chromium has a deferred prompt", () => {
    const local = memory();
    noteVisit(local, memory());
    const visitCount = noteVisit(local, memory());
    assert.equal(visitCount, 2);
    assert.equal(canShowPwaPrompt(promptInput({ visitCount })), "chromium");
  });

  it("shows after the user starts watching, including on the first visit", () => {
    const local = memory();
    const visitCount = noteVisit(local, memory());
    assert.equal(canShowPwaPrompt(promptInput({ visitCount })), null);
    markStartedWatching(local);
    assert.equal(hasStartedWatching(local), true);
    assert.equal(
      canShowPwaPrompt(promptInput({ visitCount, startedWatching: true })),
      "chromium",
    );
  });

  it("hides for 14 days after dismiss and shows again once that window ends", () => {
    const local = memory();
    const dismissedAt = Date.UTC(2026, 0, 1);
    rememberDismiss(local, dismissedAt);
    assert.equal(readDismissedAt(local), dismissedAt);
    assert.equal(isDismissActive(dismissedAt, dismissedAt + PWA_DISMISS_MS - 1), true);
    assert.equal(isDismissActive(dismissedAt, dismissedAt + PWA_DISMISS_MS), false);
    assert.equal(PWA_DISMISS_MS, 14 * 24 * 60 * 60 * 1000);

    const base = promptInput({ visitCount: 3, dismissedAt });
    assert.equal(canShowPwaPrompt({ ...base, now: dismissedAt + PWA_DISMISS_MS - 1 }), null);
    assert.equal(canShowPwaPrompt({ ...base, now: dismissedAt + PWA_DISMISS_MS }), "chromium");
  });

  it("never shows when the app is already installed", () => {
    assert.equal(isStandaloneDisplay({ displayModeStandalone: true }), true);
    assert.equal(isStandaloneDisplay({ displayModeStandalone: false, navigatorStandalone: true }), true);
    assert.equal(isStandaloneDisplay({ displayModeStandalone: false, navigatorStandalone: false }), false);
    assert.equal(
      canShowPwaPrompt(promptInput({ visitCount: 4, startedWatching: true, standalone: true })),
      null,
    );
  });

  it("uses the iOS Share instructions variant without a deferred prompt", () => {
    const safari =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
    assert.equal(detectPwaPlatform({ userAgent: safari, platform: "iPhone", maxTouchPoints: 5 }), "ios");
    assert.equal(
      detectPwaPlatform({
        userAgent:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
        platform: "MacIntel",
        maxTouchPoints: 5,
      }),
      "ios",
    );
    assert.equal(canShowPwaPrompt(promptInput({ visitCount: 2, platform: "ios", hasDeferredPrompt: false })), "ios");
    assert.match(PWA_INSTALL_COPY.ios.body, /Share/);
    assert.match(PWA_INSTALL_COPY.ios.body, /Add to Home Screen/);
    assert.equal("accept" in PWA_INSTALL_COPY.ios, false);
    assert.equal(PWA_INSTALL_COPY.chromium.accept, "Install");
    assert.equal(PWA_INSTALL_COPY.chromium.dismiss, "Not now");
  });

  it("does not show a Chromium prompt until beforeinstallprompt is captured", () => {
    assert.equal(canShowPwaPrompt(promptInput({ visitCount: 2, hasDeferredPrompt: false })), null);
    const chrome =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
    assert.equal(detectPwaPlatform({ userAgent: chrome, platform: "Win32", maxTouchPoints: 0 }), "chromium");
    const desktopSafari =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
    assert.equal(detectPwaPlatform({ userAgent: desktopSafari, platform: "MacIntel", maxTouchPoints: 0 }), "other");
    assert.equal(canShowPwaPrompt(promptInput({ visitCount: 3, platform: "other" })), null);
  });

  it("stores the deferred prompt and reports the install choice", async () => {
    let prevented = false;
    let prompts = 0;
    const seen: string[] = [];
    const unsubscribe = subscribeInstallPrompt(() => seen.push("ready"));
    onBeforeInstallPrompt({
      preventDefault() {
        prevented = true;
      },
      async prompt() {
        prompts += 1;
      },
      userChoice: Promise.resolve({ outcome: "accepted" }),
    });
    assert.equal(prevented, true);
    assert.equal(prompts, 0);
    assert.deepEqual(seen, ["ready"]);
    assert.equal(getDeferredInstallPrompt() !== null, true);
    assert.equal(await acceptDeferredInstallPrompt(), "accepted");
    assert.equal(prompts, 1);
    assert.equal(getDeferredInstallPrompt(), null);
    assert.equal(await acceptDeferredInstallPrompt(), "unavailable");
    unsubscribe();
  });

  it("reports a dismissed browser prompt and a failed prompt call", async () => {
    onBeforeInstallPrompt({
      preventDefault() {},
      async prompt() {},
      userChoice: Promise.resolve({ outcome: "dismissed" }),
    });
    assert.equal(await acceptDeferredInstallPrompt(), "dismissed");

    onBeforeInstallPrompt({
      preventDefault() {},
      async prompt() {
        throw new Error("blocked");
      },
      userChoice: Promise.resolve({ outcome: "accepted" }),
    });
    assert.equal(await acceptDeferredInstallPrompt(), "unavailable");
  });
});
