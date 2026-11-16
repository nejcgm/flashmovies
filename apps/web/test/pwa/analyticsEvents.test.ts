import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CONTINUE_WATCHING_CLICK,
  CONTINUE_WATCHING_SHOWN,
  PWA_INSTALLED,
  PWA_LAUNCH,
  PWA_LAUNCH_SESSION_KEY,
  PWA_PROMPT_ACCEPTED,
  PWA_PROMPT_DISMISSED,
  PWA_PROMPT_SHOWN,
  trackContinueWatchingClick,
  trackContinueWatchingShown,
  trackPwaInstalled,
  trackPwaLaunch,
  trackPwaPromptAccepted,
  trackPwaPromptDismissed,
  trackPwaPromptShown,
} from "../../src/utils/pwaAnalytics.ts";
import type { KeyValueStorage } from "../../src/utils/pwaInstall.ts";

function memory(): KeyValueStorage & { values: Map<string, string> } {
  const values = new Map<string, string>();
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

function installGtag() {
  const events: unknown[][] = [];
  const target = globalThis as typeof globalThis & {
    window: { gtag: (...args: unknown[]) => void };
  };
  target.window = {
    gtag: (...args: unknown[]) => {
      events.push(args);
    },
  };
  return events;
}

describe("pwa and continue watching analytics", () => {
  it("sends the install prompt, installed, and launch events", () => {
    assert.equal(PWA_PROMPT_SHOWN, "pwa_prompt_shown");
    assert.equal(PWA_PROMPT_ACCEPTED, "pwa_prompt_accepted");
    assert.equal(PWA_PROMPT_DISMISSED, "pwa_prompt_dismissed");
    assert.equal(PWA_INSTALLED, "pwa_installed");
    assert.equal(PWA_LAUNCH, "pwa_launch");

    const events = installGtag();
    const session = memory();
    assert.equal(trackPwaPromptShown("ios"), true);
    assert.equal(trackPwaPromptAccepted("chromium"), true);
    assert.equal(trackPwaPromptDismissed("ios"), true);
    assert.equal(trackPwaInstalled(), true);
    assert.equal(trackPwaLaunch(false, session), false);
    assert.equal(trackPwaLaunch(true, session), true);
    assert.equal(trackPwaLaunch(true, session), false);
    assert.equal(session.getItem(PWA_LAUNCH_SESSION_KEY), "1");

    assert.deepEqual(events, [
      ["event", "pwa_prompt_shown", { prompt_variant: "ios", prompt_source: "banner" }],
      ["event", "pwa_prompt_accepted", { prompt_variant: "chromium", prompt_source: "banner" }],
      ["event", "pwa_prompt_dismissed", { prompt_variant: "ios", prompt_source: "banner" }],
      ["event", "pwa_installed"],
      ["event", "pwa_launch"],
    ]);
  });

  it("tags install prompt events from the menu with prompt_source menu", () => {
    const events = installGtag();
    assert.equal(trackPwaPromptShown("chromium", "menu"), true);
    assert.equal(trackPwaPromptAccepted("chromium", "menu"), true);
    assert.equal(trackPwaPromptDismissed("ios", "menu"), true);
    assert.deepEqual(events, [
      ["event", "pwa_prompt_shown", { prompt_variant: "chromium", prompt_source: "menu" }],
      ["event", "pwa_prompt_accepted", { prompt_variant: "chromium", prompt_source: "menu" }],
      ["event", "pwa_prompt_dismissed", { prompt_variant: "ios", prompt_source: "menu" }],
    ]);
  });

  it("does not mark a standalone launch as sent when gtag is missing", () => {
    const target = globalThis as typeof globalThis & { window?: unknown };
    target.window = {};
    const session = memory();
    assert.equal(trackPwaLaunch(true, session), false);
    assert.equal(session.getItem(PWA_LAUNCH_SESSION_KEY), null);
    const events = installGtag();
    assert.equal(trackPwaLaunch(true, session), true);
    assert.equal(events.length, 1);
  });

  it("sends continue_watching_shown once per call with the row count", () => {
    assert.equal(CONTINUE_WATCHING_SHOWN, "continue_watching_shown");
    const events = installGtag();
    assert.equal(trackContinueWatchingShown(0), false);
    assert.equal(trackContinueWatchingShown(3), true);
    assert.deepEqual(events, [["event", "continue_watching_shown", { count: 3 }]]);
  });

  it("sends continue_watching_click with item id, type, and position", () => {
    assert.equal(CONTINUE_WATCHING_CLICK, "continue_watching_click");
    const events = installGtag();
    assert.equal(trackContinueWatchingClick({ id: "550", type: "movie", position: 1 }), true);
    assert.deepEqual(events, [
      [
        "event",
        "continue_watching_click",
        { item_id: "550", item_type: "movie", position: 1 },
      ],
    ]);
  });
});
