import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  dispatchPageView,
  gtagWillRunCommand,
  isGaDocumentHidden,
  isGaPageExiting,
  noteGaHit,
  reportWebVital,
  resetGaRuntimeForTests,
  shouldSkipHiddenExpiredGaSession,
} from "../../src/utils/gaPageView.ts";

const ORIGIN = "https://flashmovies.xyz";
const PAGE = {
  page_title: "Watch Fight Club Free Online — Flash Movies",
  page_location: "https://flashmovies.xyz/full-movie?type=movie&id=550",
};

function installBrowser(visibility: { state: string }): {
  queued: unknown[];
  documentListeners: Map<string, Array<() => void>>;
  windowListeners: Map<string, Array<() => void>>;
} {
  const queued: unknown[] = [];
  const documentListeners = new Map<string, Array<() => void>>();
  const windowListeners = new Map<string, Array<() => void>>();
  const target = globalThis as typeof globalThis & {
    window: Window;
    document: Document;
  };
  target.window = {
    dataLayer: queued,
    location: {
      origin: ORIGIN,
      pathname: "/full-movie",
      search: "?type=movie&id=550",
    },
    navigator: { webdriver: false, userAgent: "Mozilla/5.0 Chrome/120.0.0.0" },
    addEventListener(type: string, fn: () => void) {
      const list = windowListeners.get(type) || [];
      list.push(fn);
      windowListeners.set(type, list);
    },
  } as unknown as Window;
  const documentMock = {
    title: PAGE.page_title,
    referrer: "",
    createElement() {
      return { addEventListener() {} };
    },
    head: { appendChild() {} },
    addEventListener(type: string, fn: () => void) {
      const list = documentListeners.get(type) || [];
      list.push(fn);
      documentListeners.set(type, list);
    },
  };
  Object.defineProperty(documentMock, "visibilityState", {
    get() {
      return visibility.state;
    },
  });
  target.document = documentMock as unknown as Document;
  resetGaRuntimeForTests();
  dispatchPageView(PAGE, "G-TEST");
  return { queued, documentListeners, windowListeners };
}

function commands(queued: unknown[]): unknown[][] {
  return (queued.filter(gtagWillRunCommand) as unknown[][]).filter(
    (command) => command[0] === "event",
  );
}

function pageViews(queued: unknown[]): unknown[][] {
  return commands(queued).filter((command) => command[1] === "page_view");
}

describe("hidden-tab session expiry", () => {
  it("does not renew or send CLS when a hidden tab reports CLS after the idle gap", () => {
    const visibility = { state: "visible" };
    const { queued } = installBrowser(visibility);
    assert.equal(pageViews(queued).length, 1);

    noteGaHit(Date.now() - 31 * 60 * 1000);
    visibility.state = "hidden";
    assert.equal(isGaDocumentHidden(), true);
    assert.equal(shouldSkipHiddenExpiredGaSession(), true);

    reportWebVital({ name: "CLS", delta: 0.12, id: "v3-cls" });

    const events = commands(queued).map((command) => command[1]);
    assert.deepEqual(events, ["page_view"]);
    assert.equal(pageViews(queued).length, 1);
  });

  it("still sends CLS on a hidden tab while the session is active", () => {
    const visibility = { state: "visible" };
    const { queued } = installBrowser(visibility);
    visibility.state = "hidden";
    assert.equal(shouldSkipHiddenExpiredGaSession(), false);

    reportWebVital({ name: "CLS", delta: 0.04, id: "v3-cls-live" });

    const events = commands(queued);
    assert.equal(events.at(-1)?.[1], "CLS");
    assert.equal(pageViews(queued).length, 1);
  });

  it("does not renew when a hidden-tab GA event arrives after the idle gap", () => {
    const visibility = { state: "visible" };
    const { queued } = installBrowser(visibility);
    noteGaHit(Date.now() - 31 * 60 * 1000);
    visibility.state = "hidden";

    (globalThis as typeof globalThis & { window: Window & { gtag: (...args: unknown[]) => void } }).window.gtag(
      "event",
      "CLS",
      { non_interaction: true },
    );

    assert.equal(pageViews(queued).length, 1);
    assert.equal(commands(queued).at(-1)?.[1], "CLS");
  });

  it("still renews on an active tab after the idle gap", () => {
    const visibility = { state: "visible" };
    const { queued } = installBrowser(visibility);
    noteGaHit(Date.now() - 31 * 60 * 1000);

    reportWebVital({ name: "CLS", delta: 0.01, id: "v3-cls-visible" });

    assert.equal(pageViews(queued).length, 2);
    assert.equal(commands(queued).at(-1)?.[1], "CLS");
    assert.equal(
      (pageViews(queued)[1][2] as { landing_path?: string }).landing_path,
      "/full-movie",
    );
  });

  it("does not renew or send CLS when pagehide fires before the tab is hidden", () => {
    const visibility = { state: "visible" };
    const { queued, windowListeners } = installBrowser(visibility);
    noteGaHit(Date.now() - 31 * 60 * 1000);
    assert.equal(isGaDocumentHidden(), false);

    windowListeners.get("pagehide")?.[0]?.();
    assert.equal(isGaPageExiting(), true);
    assert.equal(shouldSkipHiddenExpiredGaSession(), true);

    reportWebVital({ name: "CLS", delta: 0.08, id: "v3-cls-pagehide" });

    const events = commands(queued).map((command) => command[1]);
    assert.deepEqual(events, ["page_view"]);
    assert.equal(pageViews(queued).length, 1);
  });

  it("still sends CLS on pagehide while the session is active", () => {
    const visibility = { state: "visible" };
    const { queued, windowListeners } = installBrowser(visibility);
    windowListeners.get("pagehide")?.[0]?.();
    assert.equal(shouldSkipHiddenExpiredGaSession(), false);

    reportWebVital({ name: "CLS", delta: 0.02, id: "v3-cls-pagehide-live" });

    assert.equal(commands(queued).at(-1)?.[1], "CLS");
    assert.equal(pageViews(queued).length, 1);
  });

  it("allows renewal again after pageshow following pagehide", () => {
    const visibility = { state: "visible" };
    const { queued, windowListeners } = installBrowser(visibility);
    windowListeners.get("pagehide")?.[0]?.();
    windowListeners.get("pageshow")?.[0]?.();
    assert.equal(isGaPageExiting(), false);

    noteGaHit(Date.now() - 31 * 60 * 1000);
    reportWebVital({ name: "LCP", delta: 1200, id: "v3-lcp-restore" });
    assert.equal(pageViews(queued).length, 2);
  });

  it("renews when a hidden tab becomes visible after the idle gap", () => {
    const visibility = { state: "hidden" };
    const { queued, documentListeners } = installBrowser(visibility);
    noteGaHit(Date.now() - 31 * 60 * 1000);
    documentListeners.get("visibilitychange")?.[0]?.();
    assert.equal(pageViews(queued).length, 1);

    visibility.state = "visible";
    documentListeners.get("visibilitychange")?.[0]?.();
    assert.equal(pageViews(queued).length, 2);
  });
});
