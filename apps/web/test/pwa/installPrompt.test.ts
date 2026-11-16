import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import {
  PWA_DISMISS_MS,
  PWA_INSTALL_COPY,
  PWA_SHOW_IOS_INSTRUCTIONS_EVENT,
  acceptDeferredInstallPrompt,
  canShowPwaPrompt,
  clearDeferredInstallPrompt,
  detectPwaPlatform,
  getDeferredInstallPrompt,
  installMenuAction,
  isDismissActive,
  isStandaloneDisplay,
  onBeforeInstallPrompt,
  readDismissedAt,
  rememberDismiss,
  resetInstallPromptState,
  subscribeInstallPrompt,
  type KeyValueStorage,
  requestIosInstallInstructions,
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

  it("shows on the first visit when Chromium has a deferred prompt", () => {
    const local = memory();
    assert.equal(readDismissedAt(local), null);
    assert.equal(
      canShowPwaPrompt(promptInput({ dismissedAt: readDismissedAt(local), now: Date.now() })),
      "chromium",
    );
  });

  it("shows the iOS instructions on the first visit", () => {
    assert.equal(
      canShowPwaPrompt(promptInput({ platform: "ios", hasDeferredPrompt: false })),
      "ios",
    );
  });

  it("hides the banner for 3 days after dismiss and shows again once that window ends", () => {
    const local = memory();
    const dismissedAt = Date.UTC(2026, 0, 1);
    rememberDismiss(local, dismissedAt);
    assert.equal(readDismissedAt(local), dismissedAt);
    assert.equal(PWA_DISMISS_MS, 3 * 24 * 60 * 60 * 1000);
    assert.equal(isDismissActive(dismissedAt, dismissedAt + PWA_DISMISS_MS - 1), true);
    assert.equal(isDismissActive(dismissedAt, dismissedAt + PWA_DISMISS_MS), false);

    const base = promptInput({ dismissedAt });
    assert.equal(canShowPwaPrompt({ ...base, now: dismissedAt + 2 * 24 * 60 * 60 * 1000 }), null);
    assert.equal(canShowPwaPrompt({ ...base, now: dismissedAt + PWA_DISMISS_MS - 1 }), null);
    assert.equal(canShowPwaPrompt({ ...base, now: dismissedAt + PWA_DISMISS_MS }), "chromium");
    assert.equal(
      canShowPwaPrompt({ ...base, platform: "ios", now: dismissedAt + PWA_DISMISS_MS - 1 }),
      null,
    );
  });

  it("never shows when the app is already installed", () => {
    assert.equal(isStandaloneDisplay({ displayModeStandalone: true }), true);
    assert.equal(isStandaloneDisplay({ displayModeStandalone: false, navigatorStandalone: true }), true);
    assert.equal(isStandaloneDisplay({ displayModeStandalone: false, navigatorStandalone: false }), false);
    assert.equal(canShowPwaPrompt(promptInput({ standalone: true })), null);
    assert.equal(canShowPwaPrompt(promptInput({ standalone: true, platform: "ios" })), null);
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
    assert.equal(canShowPwaPrompt(promptInput({ platform: "ios", hasDeferredPrompt: false })), "ios");
    assert.match(PWA_INSTALL_COPY.ios.body, /Share/);
    assert.match(PWA_INSTALL_COPY.ios.body, /Add to Home Screen/);
    assert.equal("accept" in PWA_INSTALL_COPY.ios, false);
    assert.equal(PWA_INSTALL_COPY.chromium.accept, "Install");
    assert.equal("dismiss" in PWA_INSTALL_COPY.chromium, false);
    assert.equal("dismiss" in PWA_INSTALL_COPY.ios, false);
  });

  it("does not show a Chromium prompt until beforeinstallprompt is captured", () => {
    assert.equal(canShowPwaPrompt(promptInput({ hasDeferredPrompt: false })), null);
    const chrome =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
    assert.equal(detectPwaPlatform({ userAgent: chrome, platform: "Win32", maxTouchPoints: 0 }), "chromium");
    const desktopSafari =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
    assert.equal(detectPwaPlatform({ userAgent: desktopSafari, platform: "MacIntel", maxTouchPoints: 0 }), "other");
    assert.equal(canShowPwaPrompt(promptInput({ platform: "other" })), null);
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

  it("tells subscribers when the deferred prompt is used or cleared", async () => {
    const seen: string[] = [];
    subscribeInstallPrompt(() => seen.push(getDeferredInstallPrompt() ? "ready" : "gone"));
    onBeforeInstallPrompt({
      preventDefault() {},
      async prompt() {},
      userChoice: Promise.resolve({ outcome: "dismissed" }),
    });
    assert.equal(await acceptDeferredInstallPrompt(), "dismissed");
    onBeforeInstallPrompt({
      preventDefault() {},
      async prompt() {},
      userChoice: Promise.resolve({ outcome: "accepted" }),
    });
    clearDeferredInstallPrompt();
    clearDeferredInstallPrompt();
    assert.deepEqual(seen, ["ready", "gone", "ready", "gone"]);
  });

  it("calls prompt() synchronously so the click's user gesture still applies", () => {
    let prompts = 0;
    onBeforeInstallPrompt({
      preventDefault() {},
      async prompt() {
        prompts += 1;
      },
      userChoice: Promise.resolve({ outcome: "accepted" }),
    });
    void acceptDeferredInstallPrompt();
    assert.equal(prompts, 1);
  });
});

describe("Install app menu entry", () => {
  afterEach(() => {
    resetInstallPromptState();
    delete (globalThis as { window?: unknown }).window;
  });

  it("still works after the banner was dismissed", () => {
    const now = Date.UTC(2026, 10, 16);
    const dismissed = promptInput({ dismissedAt: now - 60_000, now });
    assert.equal(canShowPwaPrompt(dismissed), null);
    assert.equal(installMenuAction(dismissed), "chromium");
    assert.equal(installMenuAction({ ...dismissed, platform: "ios", hasDeferredPrompt: false }), "ios");
  });

  it("is hidden when running standalone", () => {
    assert.equal(installMenuAction(promptInput({ standalone: true })), null);
    assert.equal(
      installMenuAction(promptInput({ standalone: true, platform: "ios", hasDeferredPrompt: false })),
      null,
    );
  });

  it("is hidden without an install path (Firefox, in-app browsers, Chromium before beforeinstallprompt)", () => {
    const firefox = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";
    const iosInApp =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/480.0]";
    const iosChrome =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1";
    for (const userAgent of [firefox, iosInApp, iosChrome]) {
      const platform = detectPwaPlatform({ userAgent, platform: "", maxTouchPoints: 5 });
      assert.equal(platform, "other", userAgent);
      assert.equal(installMenuAction(promptInput({ platform, hasDeferredPrompt: false })), null);
    }
    assert.equal(installMenuAction(promptInput({ hasDeferredPrompt: false })), null);
  });

  it("on iOS asks the banner to open the Share instructions", () => {
    const target = new EventTarget();
    (globalThis as { window?: unknown }).window = target;
    const fired: string[] = [];
    target.addEventListener(PWA_SHOW_IOS_INSTRUCTIONS_EVENT, (event) => fired.push(event.type));
    requestIosInstallInstructions();
    assert.deepEqual(fired, [PWA_SHOW_IOS_INSTRUCTIONS_EVENT]);

    const banner = readFileSync(
      new URL("../../src/components/pwa/PwaInstallPrompt.tsx", import.meta.url),
      "utf8",
    );
    assert.match(banner, /addEventListener\(PWA_SHOW_IOS_INSTRUCTIONS_EVENT/);
    // The menu opening ignores the dismiss cooldown and is tagged as source "menu".
    assert.match(banner, /variant: "ios", source: "menu"/);
  });

  it("lives in the site menu with the Install app label", () => {
    const menu = readFileSync(new URL("../../src/layout/menu/PageSelector.tsx", import.meta.url), "utf8");
    const item = readFileSync(
      new URL("../../src/components/pwa/InstallAppMenuItem.tsx", import.meta.url),
      "utf8",
    );
    assert.match(menu, /<InstallAppMenuItem/);
    assert.match(menu, /installAction && \(/);
    assert.match(item, /INSTALL_APP_MENU_LABEL = "Install app"/);
    assert.match(item, /acceptDeferredInstallPrompt\(\)/);
    assert.match(item, /requestIosInstallInstructions\(\)/);
  });
});

describe("install banner close button", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

  it("uses the site's popup X in the top-right corner instead of Not now", () => {
    const banner = read("../../src/components/pwa/PwaInstallPrompt.tsx");
    const close = read("../../src/components/common/PopupCloseButton.tsx");
    const upsell = read("../../src/components/pro/ProUpsellModal.tsx");
    assert.doesNotMatch(banner, /Not now/);
    assert.doesNotMatch(banner, /copy\.dismiss/);
    assert.match(banner, /<PopupCloseButton onClick=\{onDismiss\} \/>/);
    // Same component as the Pro upsell modal's X.
    assert.match(upsell, /<PopupCloseButton onClick=\{onClose\} \/>/);
    assert.match(close, /aria-label="Close"/);
    assert.match(close, /absolute right-3 top-3/);
    // The banner box is the positioning parent for the X.
    assert.match(banner, /className="relative mx-auto/);
    // Install stays for Chromium only.
    assert.match(banner, /variant === "chromium" \?/);
    assert.match(banner, /PWA_INSTALL_COPY\.chromium\.accept/);
  });

  it("closing remembers the 3-day dismiss and sends pwa_prompt_dismissed with its source", () => {
    const banner = read("../../src/components/pwa/PwaInstallPrompt.tsx");
    const start = banner.indexOf("const onDismiss = () => {");
    const body = banner.slice(start, banner.indexOf("};", start));
    assert.match(body, /rememberDismiss\(local, Date\.now\(\)\)/);
    assert.match(body, /trackPwaPromptDismissed\(variant, source\)/);
    assert.match(body, /setPrompt\(null\)/);
  });
});
