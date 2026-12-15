import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FIRST_TOUCH_STORAGE_KEY } from "../../src/utils/gaAttribution.ts";
import {
  ASYNC_TITLE_WAIT_MS,
  FAQ_PAGE_TITLE,
  HOME_PAGE_TITLE,
  NOT_FOUND_PAGE_TITLE,
  SHELL_PAGE_TITLE,
  TERMS_PAGE_TITLE,
  createPageViewModel,
  clearActivityThrottleForTests,
  dispatchPageView,
  ensureGaConfig,
  fallbackPageTitle,
  installGtagFunction,
  noteGaHit,
  resetGaRuntimeForTests,
  gtagWillRunCommand,
  historyChangeEventName,
  isAsyncTitleRoute,
  isPageViewRedirect,
  normalizeRoutePath,
  readDetailTitle,
  routeKey,
  shouldFlushForPageExit,
  signalDetailTitle,
  suppressAutomaticHistoryPageViews,
  toPageLocation,
  withActivePageParams,
  type Pushable,
} from "../../src/utils/gaPageView.ts";

const ORIGIN = "https://flashmovies.xyz";

describe("gtag command shape", () => {
  it("does not treat an array as a command, even with callee set", () => {
    const plain = ["event", "page_view", { page_title: "Home" }];
    assert.equal(gtagWillRunCommand(plain), false);
    Object.defineProperty(plain, "callee", { value: function mark() {} });
    assert.equal(Object.prototype.hasOwnProperty.call(plain, "callee"), true);
    assert.equal(gtagWillRunCommand(plain), false);
  });
});

describe("toPageLocation", () => {
  it("builds an absolute URL and drops the fragment", () => {
    assert.equal(
      toPageLocation(ORIGIN, "/list-items", "?type=movie&search=popular#hero"),
      "https://flashmovies.xyz/list-items?type=movie&search=popular",
    );
  });

  it("omits a question mark when there is no query", () => {
    assert.equal(toPageLocation(`${ORIGIN}/`, "/", ""), "https://flashmovies.xyz/");
  });

  it("strips a trailing slash from the path and keeps the query string", () => {
    assert.equal(
      toPageLocation(ORIGIN, "/movie-info/", "?type=movie&id=550&utm_source=ig"),
      "https://flashmovies.xyz/movie-info?type=movie&id=550&utm_source=ig",
    );
    assert.equal(
      toPageLocation(ORIGIN, "/FULL-MOVIE///", "?type=tv&id=1396"),
      "https://flashmovies.xyz/FULL-MOVIE?type=tv&id=1396",
    );
    assert.equal(toPageLocation(ORIGIN, "/", "?q=1"), "https://flashmovies.xyz/?q=1");
    assert.equal(toPageLocation(ORIGIN, "///", ""), "https://flashmovies.xyz/");
  });
});

describe("normalizeRoutePath", () => {
  it("strips trailing slashes, lowercases, and uses / when empty", () => {
    assert.equal(normalizeRoutePath("/Movie-Info/"), "/movie-info");
    assert.equal(normalizeRoutePath("/FULL-MOVIE///"), "/full-movie");
    assert.equal(normalizeRoutePath("/"), "/");
    assert.equal(normalizeRoutePath(""), "/");
    assert.equal(normalizeRoutePath("///"), "/");
    assert.equal(routeKey("/Movie-Info/", "?type=movie&id=550"), routeKey("/movie-info", "?type=movie&id=550"));
  });

  it("treats slash and case variants as the detail routes, not 404", () => {
    for (const pathname of ["/movie-info/", "/Movie-Info", "/FULL-MOVIE/"]) {
      assert.equal(isAsyncTitleRoute(pathname), true);
      const title = fallbackPageTitle(pathname, "?type=movie&id=550");
      assert.notEqual(title, NOT_FOUND_PAGE_TITLE);
    }
    assert.equal(fallbackPageTitle("/Movie-Info/", "?id=1"), "Movie — Flash Movies");
    assert.equal(fallbackPageTitle("/FULL-MOVIE/", ""), "Watch — Flash Movies");
    assert.equal(fallbackPageTitle("/List-Items/", "?title=most-popular-movies&type=movie&search=popular"), "Most Popular Movies - Flash Movies");
  });
});

describe("page exit flush", () => {
  it("flushes on pagehide and when the document is hidden", () => {
    assert.equal(ASYNC_TITLE_WAIT_MS >= 8000 && ASYNC_TITLE_WAIT_MS <= 10000, true);
    assert.equal(shouldFlushForPageExit("pagehide"), true);
    assert.equal(shouldFlushForPageExit("visibilitychange", "hidden"), true);
    assert.equal(shouldFlushForPageExit("visibilitychange", "visible"), false);
  });
});

describe("redirect locations", () => {
  it("marks parameter-less list routes, including slash and case variants", () => {
    assert.equal(isPageViewRedirect("/list-items", ""), true);
    assert.equal(isPageViewRedirect("/list-items/", ""), true);
    assert.equal(isPageViewRedirect("/LIST-ITEMS", "?type=movie"), true);
    assert.equal(
      isPageViewRedirect("/list-items", "?type=movie&search=popular&title=most-popular-movies"),
      false,
    );
    assert.equal(isPageViewRedirect("/movie-info", "?type=movie&id=1439112"), false);
  });
});

describe("fallbackPageTitle", () => {
  it("never returns a blank title", () => {
    const routes: Array<[string, string]> = [
      ["/", ""],
      ["/list-items", "?type=movie&search=popular&title=most-popular-movies"],
      ["/list-items", ""],
      ["/movie-info", "?type=movie&id=550"],
      ["/full-movie", "?type=tv&id=1396"],
      ["/watchlist", ""],
      ["/terms-and-conditions", ""],
      ["/no-such-page", ""],
    ];
    for (const [pathname, search] of routes) {
      assert.ok(fallbackPageTitle(pathname, search).trim().length > 0);
    }
  });

  it("matches the titles the SPA already sets for home, lists, watchlist, and 404", () => {
    assert.equal(fallbackPageTitle("/", ""), HOME_PAGE_TITLE);
    assert.equal(
      fallbackPageTitle(
        "/list-items",
        "?type=movie&search=trending_week&title=trending-movies-this-week",
      ),
      "Trending Movies This Week - Flash Movies",
    );
    assert.equal(
      fallbackPageTitle("/watchlist", ""),
      "My Watchlist - Flash Movies",
    );
    assert.equal(
      fallbackPageTitle("/missing", ""),
      "404 - Page Not Found | Flash Movies",
    );
  });

  it("uses the same FAQ and Terms strings as those pages' Meta titles", () => {
    assert.equal(FAQ_PAGE_TITLE, "Frequently Asked Questions — Flash Movies");
    assert.equal(TERMS_PAGE_TITLE, "Terms and Conditions — Flash Movies");
    assert.equal(
      fallbackPageTitle("/frequently-asked-questions", ""),
      FAQ_PAGE_TITLE,
    );
    assert.equal(
      fallbackPageTitle("/Frequently-Asked-Questions/", ""),
      FAQ_PAGE_TITLE,
    );
    assert.equal(fallbackPageTitle("/terms-and-conditions", ""), TERMS_PAGE_TITLE);
    assert.equal(
      fallbackPageTitle("/Terms-And-Conditions/", ""),
      TERMS_PAGE_TITLE,
    );
  });
});

describe("createPageViewModel", () => {
  it("sends one page_view immediately for a route whose title is known", () => {
    const model = createPageViewModel(ORIGIN);
    const first = model.onRoute("/", "", "");
    assert.equal(first.length, 1);
    assert.equal(first[0].page_title, HOME_PAGE_TITLE);
    assert.equal(first[0].page_location, "https://flashmovies.xyz/");
    assert.equal(first[0].page_referrer, undefined);
    assert.equal(model.isPending(), false);
    assert.deepEqual(model.onRoute("/", "", HOME_PAGE_TITLE), []);
    assert.equal(model.flush(), null);
  });

  it("waits for a detail title and does not send a second hit when it arrives", () => {
    const model = createPageViewModel(ORIGIN);
    assert.deepEqual(
      model.onRoute("/movie-info", "?type=movie&id=550", ""),
      [],
    );
    assert.equal(model.isPending(), true);
    const settled = model.onTitle(
      "Fight Club (1999) — Watch Free Online | Flash Movies",
    );
    assert.ok(settled);
    assert.equal(
      settled?.page_title,
      "Fight Club (1999) — Watch Free Online | Flash Movies",
    );
    assert.equal(
      settled?.page_location,
      "https://flashmovies.xyz/movie-info?type=movie&id=550",
    );
    assert.equal(model.onTitle("Fight Club (1999) — Watch Free Online | Flash Movies"), null);
    assert.equal(model.flush(), null);
  });

  it("flushes a non-empty fallback once when the detail title never arrives", () => {
    const model = createPageViewModel(ORIGIN);
    model.onRoute("/full-movie", "?type=tv&id=1396", HOME_PAGE_TITLE);
    assert.equal(model.onTitle(HOME_PAGE_TITLE), null);
    const flushed = model.flush();
    assert.equal(flushed?.page_title, "Watch — Flash Movies");
    assert.equal(
      flushed?.page_location,
      "https://flashmovies.xyz/full-movie?type=tv&id=1396",
    );
    assert.equal(model.onTitle("Watch Breaking Bad Free Online — Flash Movies"), null);
  });

  it("counts a route change once and sets the previous location as referrer", () => {
    const model = createPageViewModel(ORIGIN);
    model.onRoute("/", "", "");
    const next = model.onRoute(
      "/list-items",
      "?type=movie&search=popular&title=most-popular-movies",
      HOME_PAGE_TITLE,
    );
    assert.equal(next.length, 1);
    assert.equal(next[0].page_title, "Most Popular Movies - Flash Movies");
    assert.equal(next[0].page_referrer, "https://flashmovies.xyz/");
    assert.deepEqual(
      model.onRoute(
        "/list-items",
        "?type=movie&search=popular&title=most-popular-movies",
        "Most Popular Movies - Flash Movies",
      ),
      [],
    );
  });

  it("strips the trailing slash on a detail path and does not send a second hit", () => {
    const model = createPageViewModel(ORIGIN);
    assert.deepEqual(
      model.onRoute("/Movie-Info/", "?type=movie&id=550", HOME_PAGE_TITLE),
      [],
    );
    assert.equal(model.isPending(), true);
    const settled = model.onTitle(
      "Fight Club (1999) — Watch Free Online | Flash Movies",
      "signal",
    );
    assert.equal(
      settled?.page_location,
      "https://flashmovies.xyz/Movie-Info?type=movie&id=550",
    );
    assert.equal(
      settled?.page_title,
      "Fight Club (1999) — Watch Free Online | Flash Movies",
    );
    assert.deepEqual(
      model.onRoute("/movie-info", "?type=movie&id=550", settled?.page_title ?? ""),
      [],
    );
    assert.equal(model.flush(), null);
    assert.equal(
      model.onTitle("Fight Club (1999) — Watch Free Online | Flash Movies", "signal"),
      null,
    );
  });

  it("sends one not-found title for a bad id and ignores a later flush", () => {
    const model = createPageViewModel(ORIGIN);
    assert.deepEqual(
      model.onRoute("/movie-info", "?type=movie&id=1439112", NOT_FOUND_PAGE_TITLE),
      [],
    );
    assert.equal(model.onTitle(NOT_FOUND_PAGE_TITLE), null);
    const hit = model.onTitle(NOT_FOUND_PAGE_TITLE, "signal");
    assert.equal(hit?.page_title, NOT_FOUND_PAGE_TITLE);
    assert.equal(
      hit?.page_location,
      "https://flashmovies.xyz/movie-info?type=movie&id=1439112",
    );
    assert.equal(model.flush(), null);
    assert.equal(model.onTitle(NOT_FOUND_PAGE_TITLE, "signal"), null);
  });

  it("flushes a hidden detail page once and drops a title that arrives later", () => {
    const model = createPageViewModel(ORIGIN);
    model.onRoute("/full-movie/", "?type=tv&id=1396", "");
    assert.equal(model.isPending(), true);
    assert.equal(shouldFlushForPageExit("visibilitychange", "visible"), false);
    assert.equal(shouldFlushForPageExit("visibilitychange", "hidden"), true);
    const flushed = model.flush();
    assert.equal(flushed?.page_title, "Watch — Flash Movies");
    assert.equal(
      flushed?.page_location,
      "https://flashmovies.xyz/full-movie?type=tv&id=1396",
    );
    assert.equal(model.flush(), null);
    assert.equal(
      model.onTitle("Watch Breaking Bad Free Online — Flash Movies", "signal"),
      null,
    );
    assert.equal(shouldFlushForPageExit("pagehide"), true);
    assert.equal(model.flush(), null);
  });

  it("does not emit the redirect source, so the destination is the only new hit", () => {
    const direct = createPageViewModel(ORIGIN);
    assert.deepEqual(direct.skipRedirect("/list-items/", ""), []);
    const home = direct.onRoute("/", "", "");
    assert.equal(home.length, 1);
    assert.equal(home[0].page_title, HOME_PAGE_TITLE);
    assert.equal(home[0].page_location, "https://flashmovies.xyz/");
    assert.deepEqual(direct.onRoute("/", "", HOME_PAGE_TITLE), []);
    assert.deepEqual(direct.skipRedirect("/list-items", ""), []);
    assert.deepEqual(direct.onRoute("/list-items", "", ""), []);

    const returning = createPageViewModel(ORIGIN);
    returning.onRoute("/", "", "");
    assert.deepEqual(returning.skipRedirect("/LIST-ITEMS", ""), []);
    assert.deepEqual(returning.onRoute("/", "", HOME_PAGE_TITLE), []);
  });

  it("reads a detail signal once for slash and case variants of the same route", () => {
    signalDetailTitle(
      "/Movie-Info/",
      "?type=movie&id=550",
      "Fight Club (1999) — Watch Free Online | Flash Movies",
    );
    assert.equal(
      readDetailTitle("/movie-info", "?type=movie&id=550"),
      "Fight Club (1999) — Watch Free Online | Flash Movies",
    );
    assert.equal(readDetailTitle("/movie-info", "?type=movie&id=551"), null);
    const model = createPageViewModel(ORIGIN);
    model.onRoute("/movie-info/", "?type=movie&id=550", "");
    const hit = model.onTitle(readDetailTitle("/MOVIE-INFO/", "?type=movie&id=550") ?? "", "signal");
    assert.equal(
      hit?.page_title,
      "Fight Club (1999) — Watch Free Online | Flash Movies",
    );
    assert.equal(hit?.page_location, "https://flashmovies.xyz/movie-info?type=movie&id=550");
    assert.equal(model.flush(), null);
  });

  it("flushes a pending detail page once when navigating away", () => {
    const model = createPageViewModel(ORIGIN);
    model.onRoute("/movie-info", "?type=movie&id=550", "");
    const commands = model.onRoute("/watchlist", "", "");
    assert.equal(commands.length, 2);
    assert.equal(commands[0].page_title, "Movie — Flash Movies");
    assert.equal(
      commands[0].page_location,
      "https://flashmovies.xyz/movie-info?type=movie&id=550",
    );
    assert.equal(commands[1].page_title, "My Watchlist - Flash Movies");
    assert.equal(
      commands[1].page_referrer,
      "https://flashmovies.xyz/movie-info?type=movie&id=550",
    );
    assert.equal(model.isPending(), false);
  });

  it("uses the route fallback while the document still has the shell title", () => {
    const model = createPageViewModel(ORIGIN);
    const home = model.onRoute("/", "", SHELL_PAGE_TITLE);
    assert.equal(home.length, 1);
    assert.equal(home[0].page_title, HOME_PAGE_TITLE);
    const faq = model.onRoute("/frequently-asked-questions", "", SHELL_PAGE_TITLE);
    assert.equal(faq.length, 1);
    assert.equal(faq[0].page_title, FAQ_PAGE_TITLE);
    const plans = createPageViewModel(ORIGIN).onRoute("/payments/plans", "", SHELL_PAGE_TITLE);
    assert.equal(plans.length, 1);
    assert.equal(plans[0].page_title, "Plans — Flash Movies");
  });

  it("ignores the shell title on a detail route and still sends that string from a signal", () => {
    const model = createPageViewModel(ORIGIN);
    assert.deepEqual(
      model.onRoute("/movie-info", "?type=movie&id=1", SHELL_PAGE_TITLE),
      [],
    );
    assert.equal(model.isPending(), true);
    assert.equal(model.onTitle(SHELL_PAGE_TITLE), null);
    assert.equal(model.onTitle(HOME_PAGE_TITLE), null);
    const hit = model.onTitle(SHELL_PAGE_TITLE, "signal");
    assert.equal(hit?.page_title, SHELL_PAGE_TITLE);
    assert.equal(hit?.page_location, "https://flashmovies.xyz/movie-info?type=movie&id=1");
    assert.equal(model.isPending(), false);
    assert.equal(model.flush(), null);
    assert.equal(model.onTitle(SHELL_PAGE_TITLE, "signal"), null);
  });

  it("sends a later detail title after the shell title", () => {
    const model = createPageViewModel(ORIGIN);
    assert.deepEqual(
      model.onRoute("/full-movie", "?type=tv&id=1", SHELL_PAGE_TITLE),
      [],
    );
    assert.equal(model.onTitle(SHELL_PAGE_TITLE), null);
    const hit = model.onTitle("Watch — Flash Movies");
    assert.equal(hit?.page_title, "Watch — Flash Movies");
    assert.equal(hit?.page_location, "https://flashmovies.xyz/full-movie?type=tv&id=1");
    assert.equal(model.flush(), null);
  });
});

describe("history page views", () => {
  it("recognizes enhanced-measurement history messages only", () => {
    assert.equal(
      historyChangeEventName({ event: "gtm.historyChange-v2" }),
      "gtm.historyChange-v2",
    );
    assert.equal(historyChangeEventName({ event: "page_view" }), null);
    assert.equal(historyChangeEventName(["event", "page_view", {}]), null);
  });

  it("drops history messages and still forwards other commands", () => {
    const forwarded: unknown[] = [];
    const layer: Pushable = [];
    layer.push = (...args: unknown[]) => {
      forwarded.push(args[0]);
      return forwarded.length;
    };
    suppressAutomaticHistoryPageViews(layer);
    layer.push({ event: "gtm.historyChange-v2", "gtm.newUrl": "https://flashmovies.xyz/list-items" });
    layer.push({ 0: "event", 1: "page_view" });
    assert.equal(forwarded.length, 1);
    assert.deepEqual(forwarded[0], { 0: "event", 1: "page_view" });
  });
});

describe("dispatchPageView", () => {
  it("queues a manual page_view after config with send_page_view disabled", () => {
    const queued: unknown[] = [];
    const target = globalThis as typeof globalThis & {
      window: Window;
      document: Document;
    };
    target.window = {
      dataLayer: queued,
      location: { origin: ORIGIN, pathname: "/", search: "" },
      navigator: { webdriver: false, userAgent: "Mozilla/5.0 Chrome/120.0.0.0" },
      addEventListener() {},
    } as unknown as Window;
    target.document = {
      title: "",
      referrer: "",
      createElement() {
        return { addEventListener() {} };
      },
      head: { appendChild() {} },
      addEventListener() {},
    } as unknown as Document;
    resetGaRuntimeForTests();

    dispatchPageView(
      {
        page_title: HOME_PAGE_TITLE,
        page_location: "https://flashmovies.xyz/",
      },
      "G-TEST",
    );

    const commands = queued.filter(gtagWillRunCommand) as unknown[][];
    assert.equal(commands.length, 4);
    for (const command of commands) {
      assert.equal(Array.isArray(command), false);
      assert.equal(
        Object.prototype.toString.call(command),
        "[object Arguments]",
      );
    }
    assert.deepEqual(
      commands.map((command) => command[0]),
      ["js", "config", "set", "event"],
    );
    assert.deepEqual(commands[1][2], {
      send_page_view: false,
      page_location: "https://flashmovies.xyz/",
      page_title: HOME_PAGE_TITLE,
    });
    assert.equal(commands[2][1], "user_properties");
    assert.deepEqual(commands[2][2], {
      first_referrer_host: "",
      first_landing_path: "/",
    });
    assert.equal(commands[3][1], "page_view");
    assert.deepEqual(commands[3][2], {
      page_title: HOME_PAGE_TITLE,
      page_location: "https://flashmovies.xyz/",
      raw_referrer: "",
      referrer_host: "",
      landing_path: "/",
      in_app_browser: "none",
      utm_present: false,
    });
    assert.equal(target.document.title, HOME_PAGE_TITLE);

    const gtag = (target.window as Window & { gtag?: (...args: unknown[]) => void })
      .gtag;
    assert.equal(typeof gtag, "function");
    gtag?.("event", "affiliate_click", { link_url: "https://example.test/a" });
    const after = queued.filter(gtagWillRunCommand) as unknown[][];
    assert.equal(after.length, 5);
    assert.equal(Array.isArray(after[4]), false);
    assert.equal(after[4][1], "affiliate_click");
    assert.deepEqual(after[4][2], {
      link_url: "https://example.test/a",
      page_title: HOME_PAGE_TITLE,
      page_location: "https://flashmovies.xyz/",
    });

    dispatchPageView(
      {
        page_title: "My Watchlist - Flash Movies",
        page_location: "https://flashmovies.xyz/watchlist",
      },
      "G-TEST",
    );
    const later = queued.filter(gtagWillRunCommand) as unknown[][];
    const secondView = later.filter((command) => command[1] === "page_view")[1];
    assert.ok(secondView);
    assert.deepEqual(secondView[2], {
      page_title: "My Watchlist - Flash Movies",
      page_location: "https://flashmovies.xyz/watchlist",
    });
    assert.equal(
      later.filter((command) => command[1] === "user_properties").length,
      1,
    );
  });

  it("treats the shell title as unset for config and the tab", () => {
    const queued: unknown[] = [];
    const target = globalThis as typeof globalThis & {
      window: Window;
      document: Document;
    };
    target.window = {
      dataLayer: queued,
      location: { origin: ORIGIN, pathname: "/payments/plans", search: "" },
      navigator: { webdriver: false, userAgent: "Mozilla/5.0 Chrome/120.0.0.0" },
      addEventListener() {},
    } as unknown as Window;
    target.document = {
      title: SHELL_PAGE_TITLE,
      referrer: "",
      createElement() {
        return { addEventListener() {} };
      },
      head: { appendChild() {} },
      addEventListener() {},
    } as unknown as Document;
    resetGaRuntimeForTests();

    dispatchPageView(
      {
        page_title: "Plans — Flash Movies",
        page_location: "https://flashmovies.xyz/payments/plans",
      },
      "G-TEST",
    );

    const commands = queued.filter(gtagWillRunCommand) as unknown[][];
    const config = commands.find((command) => command[0] === "config");
    assert.ok(config);
    assert.equal(
      (config[2] as { page_title?: string }).page_title,
      "Plans — Flash Movies",
    );
    assert.equal(target.document.title, "Plans — Flash Movies");
  });

  it("keeps a title a page has already set", () => {
    const queued: unknown[] = [];
    const target = globalThis as typeof globalThis & {
      window: Window;
      document: Document;
    };
    target.window = {
      dataLayer: queued,
      location: { origin: ORIGIN, pathname: "/", search: "" },
      navigator: { webdriver: false, userAgent: "Mozilla/5.0 Chrome/120.0.0.0" },
      addEventListener() {},
    } as unknown as Window;
    target.document = {
      title: HOME_PAGE_TITLE,
      referrer: "",
      createElement() {
        return { addEventListener() {} };
      },
      head: { appendChild() {} },
      addEventListener() {},
    } as unknown as Document;
    resetGaRuntimeForTests();

    dispatchPageView(
      {
        page_title: "Plans — Flash Movies",
        page_location: "https://flashmovies.xyz/payments/plans",
      },
      "G-TEST",
    );

    const commands = queued.filter(gtagWillRunCommand) as unknown[][];
    const config = commands.find((command) => command[0] === "config");
    assert.ok(config);
    assert.equal((config[2] as { page_title?: string }).page_title, HOME_PAGE_TITLE);
    assert.equal(target.document.title, HOME_PAGE_TITLE);
  });

  it("does not load or send GA for headless clients", () => {
    const queued: unknown[] = [];
    let scripts = 0;
    const target = globalThis as typeof globalThis & {
      window: Window;
      document: Document;
    };
    target.window = {
      dataLayer: queued,
      location: { origin: ORIGIN, pathname: "/", search: "" },
      navigator: {
        webdriver: true,
        userAgent: "Mozilla/5.0 Chrome/120.0.0.0",
      },
      addEventListener() {},
    } as unknown as Window;
    target.document = {
      title: "",
      referrer: "https://www.google.com/",
      createElement() {
        return { addEventListener() {} };
      },
      head: {
        appendChild() {
          scripts += 1;
        },
      },
      addEventListener() {},
    } as unknown as Document;
    resetGaRuntimeForTests();

    dispatchPageView(
      {
        page_title: HOME_PAGE_TITLE,
        page_location: "https://flashmovies.xyz/",
      },
      "G-TEST",
    );
    assert.equal(queued.length, 0);
    assert.equal(scripts, 0);

    (target.window as Window & { navigator: { webdriver: boolean; userAgent: string } }).navigator = {
      webdriver: false,
      userAgent: "Mozilla/5.0 HeadlessChrome/120.0.0.0",
    };
    dispatchPageView(
      {
        page_title: HOME_PAGE_TITLE,
        page_location: "https://flashmovies.xyz/",
      },
      "G-TEST",
    );
    assert.equal(queued.length, 0);
    assert.equal(scripts, 0);
  });

  it("re-sends page_view after more than 29 minutes idle, and not before", () => {
    const queued: unknown[] = [];
    const windowListeners = new Map<string, Array<() => void>>();
    const documentListeners = new Map<string, Array<() => void>>();
    let visibilityState = "visible";
    const stored: Record<string, string> = {};
    const target = globalThis as typeof globalThis & {
      window: Window;
      document: Document;
    };
    target.window = {
      dataLayer: queued,
      location: {
        origin: ORIGIN,
        pathname: "/full-movie/",
        search: "?type=movie&id=550&utm_source=ig",
      },
      navigator: {
        webdriver: false,
        userAgent: "Mozilla/5.0 (iPhone) Instagram 300.0.0",
      },
      localStorage: {
        getItem(key: string) {
          return Object.prototype.hasOwnProperty.call(stored, key) ? stored[key] : null;
        },
        setItem(key: string, value: string) {
          stored[key] = value;
        },
      },
      addEventListener(type: string, fn: () => void) {
        const list = windowListeners.get(type) || [];
        list.push(fn);
        windowListeners.set(type, list);
      },
    } as unknown as Window;
    const documentMock = {
      title: "Watch Fight Club Free Online — Flash Movies",
      referrer: "https://www.google.com/search?q=fight+club",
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
        return visibilityState;
      },
    });
    target.document = documentMock as unknown as Document;
    resetGaRuntimeForTests();

    dispatchPageView(
      {
        page_title: "Watch Fight Club Free Online — Flash Movies",
        page_location: "https://flashmovies.xyz/full-movie?type=movie&id=550&utm_source=ig",
      },
      "G-TEST",
    );

    const pageViews = () =>
      (queued.filter(gtagWillRunCommand) as unknown[][]).filter(
        (command) => command[1] === "page_view",
      );
    assert.equal(pageViews().length, 1);
    assert.deepEqual(pageViews()[0][2], {
      page_title: "Watch Fight Club Free Online — Flash Movies",
      page_location: "https://flashmovies.xyz/full-movie?type=movie&id=550&utm_source=ig",
      raw_referrer: "https://www.google.com/search",
      referrer_host: "www.google.com",
      landing_path: "/full-movie",
      in_app_browser: "instagram",
      utm_present: true,
    });
    const touch = JSON.parse(stored[FIRST_TOUCH_STORAGE_KEY]) as {
      first_referrer_host: string;
      first_landing_path: string;
      first_seen: string;
    };
    assert.equal(touch.first_referrer_host, "www.google.com");
    assert.equal(touch.first_landing_path, "/full-movie");
    assert.match(touch.first_seen, /^\d{4}-\d{2}-\d{2}$/);

    windowListeners.get("pointerdown")?.[0]?.();
    assert.equal(pageViews().length, 1);

    noteGaHit(Date.now() - 30 * 60 * 1000);
    visibilityState = "hidden";
    documentListeners.get("visibilitychange")?.[0]?.();
    assert.equal(pageViews().length, 1);

    visibilityState = "visible";
    documentListeners.get("visibilitychange")?.[0]?.();
    assert.equal(pageViews().length, 2);
    const renewed = pageViews()[1][2] as { raw_referrer: string; landing_path: string };
    assert.equal(renewed.raw_referrer, "https://www.google.com/search");
    assert.equal(renewed.landing_path, "/full-movie");

    noteGaHit(Date.now() - 30 * 60 * 1000);
    windowListeners.get("keydown")?.[0]?.();
    assert.equal(pageViews().length, 3);
    windowListeners.get("keydown")?.[0]?.();
    assert.equal(pageViews().length, 3);

    const sets = (queued.filter(gtagWillRunCommand) as unknown[][]).filter(
      (command) => command[1] === "user_properties",
    );
    assert.equal(sets.length, 1);
    assert.equal(touch.first_referrer_host, "www.google.com");
  });

  it("activity within 29 minutes of the last collect does not send a page_view", () => {
    const queued: unknown[] = [];
    const windowListeners = new Map<string, Array<() => void>>();
    const target = globalThis as typeof globalThis & { window: Window; document: Document };
    target.window = {
      dataLayer: queued,
      location: { origin: ORIGIN, pathname: "/", search: "" },
      navigator: { webdriver: false, userAgent: "Mozilla/5.0 Chrome/120.0.0.0" },
      addEventListener(type: string, fn: () => void) {
        const list = windowListeners.get(type) || [];
        list.push(fn);
        windowListeners.set(type, list);
      },
    } as unknown as Window;
    target.document = {
      title: HOME_PAGE_TITLE,
      referrer: "",
      createElement() {
        return { addEventListener() {} };
      },
      head: { appendChild() {} },
      addEventListener() {},
    } as unknown as Document;
    resetGaRuntimeForTests();
    dispatchPageView(
      { page_title: HOME_PAGE_TITLE, page_location: "https://flashmovies.xyz/" },
      "G-TEST",
    );
    const pageViews = () =>
      (queued.filter(gtagWillRunCommand) as unknown[][]).filter(
        (command) => command[1] === "page_view",
      );
    const act = () => windowListeners.get("pointerdown")?.[0]?.();
    noteGaHit(Date.now() - 10 * 60 * 1000);
    clearActivityThrottleForTests();
    act();
    for (let burst = 0; burst < 5; burst += 1) act();
    assert.equal(pageViews().length, 1);
  });

  it("renews after 29 minutes since the last collect even if the user kept scrolling", () => {
    const queued: unknown[] = [];
    const windowListeners = new Map<string, Array<() => void>>();
    const target = globalThis as typeof globalThis & { window: Window; document: Document };
    const realNow = Date.now;
    let now = realNow();
    Date.now = () => now;
    try {
      target.window = {
        dataLayer: queued,
        location: { origin: ORIGIN, pathname: "/", search: "" },
        navigator: { webdriver: false, userAgent: "Mozilla/5.0 Chrome/120.0.0.0" },
        addEventListener(type: string, fn: () => void) {
          const list = windowListeners.get(type) || [];
          list.push(fn);
          windowListeners.set(type, list);
        },
      } as unknown as Window;
      target.document = {
        title: HOME_PAGE_TITLE,
        referrer: "",
        createElement() {
          return { addEventListener() {} };
        },
        head: { appendChild() {} },
        addEventListener() {},
      } as unknown as Document;
      resetGaRuntimeForTests();
      dispatchPageView(
        { page_title: HOME_PAGE_TITLE, page_location: "https://flashmovies.xyz/" },
        "G-TEST",
      );
      const pageViews = () =>
        (queued.filter(gtagWillRunCommand) as unknown[][]).filter(
          (command) => command[1] === "page_view",
        );
      const act = () => windowListeners.get("pointerdown")?.[0]?.();

      now += 10 * 60 * 1000;
      clearActivityThrottleForTests();
      act();
      assert.equal(pageViews().length, 1);

      now += 10 * 60 * 1000;
      clearActivityThrottleForTests();
      act();
      assert.equal(pageViews().length, 1);

      // 30 minutes after the original page_view, with only local activity
      // in between: GA's session has expired, so send a renewal page_view.
      now += 10 * 60 * 1000 + 1;
      clearActivityThrottleForTests();
      act();
      assert.equal(pageViews().length, 2);
      assert.equal(
        (pageViews()[1][2] as { landing_path?: string }).landing_path,
        "/",
      );
    } finally {
      Date.now = realNow;
    }
  });

  it("restores the wrapper after gtag.js replaces window.gtag so a late event still renews the session", () => {
    const queued: unknown[] = [];
    const target = globalThis as typeof globalThis & { window: Window; document: Document };
    target.window = {
      dataLayer: queued,
      location: { origin: ORIGIN, pathname: "/", search: "" },
      navigator: { webdriver: false, userAgent: "Mozilla/5.0 Chrome/120.0.0.0" },
      addEventListener() {},
    } as unknown as Window;
    target.document = {
      title: HOME_PAGE_TITLE,
      referrer: "",
      createElement() {
        return { addEventListener() {} };
      },
      head: { appendChild() {} },
      addEventListener() {},
    } as unknown as Document;
    resetGaRuntimeForTests();
    dispatchPageView(
      { page_title: HOME_PAGE_TITLE, page_location: "https://flashmovies.xyz/" },
      "G-TEST",
    );
    // gtag.js pushes its `arguments` object, not an array.
    const official = function officialGtag() {
      // eslint-disable-next-line prefer-rest-params -- must match gtag.js
      queued.push(arguments);
    };
    (target.window as Window & { gtag: typeof official }).gtag = official;
    installGtagFunction();
    noteGaHit(Date.now() - 30 * 60 * 1000);
    (target.window as Window & { gtag: (...args: unknown[]) => void }).gtag(
      "event",
      "user_engagement",
    );
    const events = (queued.filter(gtagWillRunCommand) as unknown[][]).filter(
      (command) => command[0] === "event",
    );
    assert.deepEqual(
      events.map((command) => command[1]),
      ["page_view", "page_view", "user_engagement"],
    );
    assert.equal((events[1][2] as { landing_path?: string }).landing_path, "/");
    assert.deepEqual(events[2][2], {
      page_title: HOME_PAGE_TITLE,
      page_location: "https://flashmovies.xyz/",
    });
  });

  it("sends exactly one page_view when activity resumes after more than 29 minutes idle", () => {
    const queued: unknown[] = [];
    const windowListeners = new Map<string, Array<() => void>>();
    const target = globalThis as typeof globalThis & { window: Window; document: Document };
    target.window = {
      dataLayer: queued,
      location: { origin: ORIGIN, pathname: "/full-movie", search: "" },
      navigator: { webdriver: false, userAgent: "Mozilla/5.0 Chrome/120.0.0.0" },
      addEventListener(type: string, fn: () => void) {
        const list = windowListeners.get(type) || [];
        list.push(fn);
        windowListeners.set(type, list);
      },
    } as unknown as Window;
    target.document = {
      title: "Watch — Flash Movies",
      referrer: "",
      createElement() {
        return { addEventListener() {} };
      },
      head: { appendChild() {} },
      addEventListener() {},
    } as unknown as Document;
    resetGaRuntimeForTests();
    dispatchPageView(
      {
        page_title: "Watch — Flash Movies",
        page_location: "https://flashmovies.xyz/full-movie",
      },
      "G-TEST",
    );
    const pageViews = () =>
      (queued.filter(gtagWillRunCommand) as unknown[][]).filter(
        (command) => command[1] === "page_view",
      );
    noteGaHit(Date.now() - 30 * 60 * 1000);
    windowListeners.get("scroll")?.[0]?.();
    assert.equal(pageViews().length, 2);
    windowListeners.get("scroll")?.[0]?.();
    windowListeners.get("pointerdown")?.[0]?.();
    assert.equal(pageViews().length, 2);
  });

  it("sends one page_view when a hidden tab becomes visible after more than 29 minutes", () => {
    const queued: unknown[] = [];
    const documentListeners = new Map<string, Array<() => void>>();
    let visibilityState = "hidden";
    const target = globalThis as typeof globalThis & { window: Window; document: Document };
    target.window = {
      dataLayer: queued,
      location: { origin: ORIGIN, pathname: "/full-movie", search: "" },
      navigator: { webdriver: false, userAgent: "Mozilla/5.0 Chrome/120.0.0.0" },
      addEventListener() {},
    } as unknown as Window;
    const documentMock = {
      title: "Watch — Flash Movies",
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
        return visibilityState;
      },
    });
    target.document = documentMock as unknown as Document;
    resetGaRuntimeForTests();
    dispatchPageView(
      {
        page_title: "Watch — Flash Movies",
        page_location: "https://flashmovies.xyz/full-movie",
      },
      "G-TEST",
    );
    const pageViews = () =>
      (queued.filter(gtagWillRunCommand) as unknown[][]).filter(
        (command) => command[1] === "page_view",
      );
    noteGaHit(Date.now() - 30 * 60 * 1000);
    documentListeners.get("visibilitychange")?.[0]?.();
    assert.equal(pageViews().length, 1);
    visibilityState = "visible";
    documentListeners.get("visibilitychange")?.[0]?.();
    assert.equal(pageViews().length, 2);
    documentListeners.get("visibilitychange")?.[0]?.();
    assert.equal(pageViews().length, 2);
  });

  it("counts automatic GA events as hits and still renews after a real idle gap", () => {
    const queued: unknown[] = [];
    const documentListeners = new Map<string, Array<() => void>>();
    let visibilityState = "visible";
    const target = globalThis as typeof globalThis & { window: Window; document: Document };
    target.window = {
      dataLayer: queued,
      location: { origin: ORIGIN, pathname: "/", search: "" },
      navigator: { webdriver: false, userAgent: "Mozilla/5.0 Chrome/120.0.0.0" },
      addEventListener() {},
    } as unknown as Window;
    const documentMock = {
      title: HOME_PAGE_TITLE,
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
        return visibilityState;
      },
    });
    target.document = documentMock as unknown as Document;
    resetGaRuntimeForTests();
    dispatchPageView(
      { page_title: HOME_PAGE_TITLE, page_location: "https://flashmovies.xyz/" },
      "G-TEST",
    );
    suppressAutomaticHistoryPageViews(queued as unknown as Pushable);
    const pageViews = () =>
      (queued.filter(gtagWillRunCommand) as unknown[][]).filter(
        (command) => command[1] === "page_view",
      );

    for (const eventName of ["user_engagement", "scroll"]) {
      noteGaHit(Date.now() - 10 * 60 * 1000);
      queued.push({ event: eventName });
      assert.equal(pageViews().length, 1);
    }

    noteGaHit(Date.now() - 31 * 60 * 1000);
    queued.push({ event: "user_engagement" });
    assert.equal(pageViews().length, 2);

    noteGaHit(Date.now() - 31 * 60 * 1000);
    queued.push({ event: "gtm.historyChange-v2" });
    assert.equal(pageViews().length, 2);
    visibilityState = "hidden";
    documentListeners.get("visibilitychange")?.[0]?.();
    assert.equal(pageViews().length, 2);
    visibilityState = "visible";
    documentListeners.get("visibilitychange")?.[0]?.();
    assert.equal(pageViews().length, 3);
  });
});

describe("withActivePageParams", () => {
  const page = {
    page_title: "Home",
    page_location: "https://flashmovies.xyz/",
  };

  it("fills a blank location and title on custom events", () => {
    assert.deepEqual(
      withActivePageParams("LCP", { value: 1, page_title: "" }, page),
      {
        value: 1,
        page_title: "Home",
        page_location: "https://flashmovies.xyz/",
      },
    );
  });

  it("does not overwrite a page_view or an explicit location", () => {
    assert.deepEqual(
      withActivePageParams("page_view", { page_title: "Keep" }, page),
      { page_title: "Keep" },
    );
    assert.deepEqual(
      withActivePageParams(
        "affiliate_click",
        { page_location: "https://flashmovies.xyz/watchlist" },
        page,
      ),
      {
        page_location: "https://flashmovies.xyz/watchlist",
        page_title: "Home",
      },
    );
  });
});

describe("events before the first page_view", () => {
  function browser(pathname: string, search: string): unknown[] {
    const queued: unknown[] = [];
    const target = globalThis as typeof globalThis & { window: Window; document: Document };
    target.window = {
      dataLayer: queued,
      location: { origin: ORIGIN, pathname, search },
      navigator: { webdriver: false, userAgent: "Mozilla/5.0 Chrome/120.0.0.0" },
      addEventListener() {},
    } as unknown as Window;
    target.document = {
      title: "",
      referrer: "",
      createElement() {
        return { addEventListener() {} };
      },
      head: { appendChild() {} },
      addEventListener() {},
    } as unknown as Document;
    resetGaRuntimeForTests();
    return queued;
  }

  function gtagFn(): (...args: unknown[]) => void {
    const target = globalThis as typeof globalThis & { window: Window };
    const fn = (target.window as Window & { gtag?: (...args: unknown[]) => void }).gtag;
    assert.equal(typeof fn, "function");
    return fn as (...args: unknown[]) => void;
  }

  it("holds an event sent while a detail page_view is pending and queues it right after that page_view", () => {
    const queued = browser("/movie-info", "?type=movie&id=550");
    ensureGaConfig("G-TEST");
    gtagFn()("event", "pwa_launch");
    gtagFn()("event", "continue_watching_shown", { count: 2 });
    assert.equal(
      (queued.filter(gtagWillRunCommand) as unknown[][]).filter((c) => c[0] === "event").length,
      0,
    );

    const location = "https://flashmovies.xyz/movie-info?type=movie&id=550";
    dispatchPageView({ page_title: "Fight Club (1999) — Flash Movies", page_location: location }, "G-TEST");

    const events = (queued.filter(gtagWillRunCommand) as unknown[][]).filter((c) => c[0] === "event");
    assert.deepEqual(
      events.map((c) => c[1]),
      ["page_view", "pwa_launch", "continue_watching_shown"],
    );
    assert.equal((events[0][2] as { landing_path?: string }).landing_path, "/movie-info");
    assert.deepEqual(events[1][2], {
      page_title: "Fight Club (1999) — Flash Movies",
      page_location: location,
    });
    assert.deepEqual(events[2][2], {
      count: 2,
      page_title: "Fight Club (1999) — Flash Movies",
      page_location: location,
    });

    gtagFn()("event", "view_item", { value: 1 });
    const after = (queued.filter(gtagWillRunCommand) as unknown[][]).filter((c) => c[0] === "event");
    assert.deepEqual(after.map((c) => c[1]), ["page_view", "pwa_launch", "continue_watching_shown", "view_item"]);
  });

  it("releases held events only once and caps how many it holds", () => {
    const queued = browser("/", "");
    ensureGaConfig("G-TEST");
    for (let i = 0; i < 60; i += 1) gtagFn()("event", `early_${i}`);
    dispatchPageView({ page_title: HOME_PAGE_TITLE, page_location: "https://flashmovies.xyz/" }, "G-TEST");
    dispatchPageView(
      { page_title: "My Watchlist - Flash Movies", page_location: "https://flashmovies.xyz/watchlist" },
      "G-TEST",
    );
    const names = (queued.filter(gtagWillRunCommand) as unknown[][])
      .filter((c) => c[0] === "event")
      .map((c) => c[1] as string);
    assert.equal(names[0], "page_view");
    assert.equal(names.filter((n) => n.startsWith("early_")).length, 50);
    assert.equal(names.indexOf("early_0"), 1);
    assert.equal(names.lastIndexOf("page_view"), 51);
  });
});
