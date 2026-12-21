import {
  buildLandingParams,
  isHeadlessAnalyticsClient,
  loadOrCreateFirstTouch,
  sessionActivityEffect,
  shouldRenewGaSession,
  type FirstTouchStorage,
  type LandingParams,
} from "./gaAttribution.ts";
import { formatTitle } from "./helpers.ts";
import { stripTrailingSlashPath } from "./urlPath.ts";

/** Same string as `Meta`'s default title. Sent on `/` so the hit is not blank. */
export const HOME_PAGE_TITLE =
  "Flash Movies — Watch Free Movies & TV Shows Online";

export const GA_MEASUREMENT_ID = "G-RNJNNRHPJ0";

/** Detail pages set `<title>` only after TMDB returns. */
export const ASYNC_TITLE_WAIT_MS = 10000;

export const NOT_FOUND_PAGE_TITLE = "404 - Page Not Found | Flash Movies";

/** Shared by `fallbackPageTitle` and the FAQ / Terms `<Meta>` titles. */
export const FAQ_PAGE_TITLE = "Frequently Asked Questions — Flash Movies";
export const TERMS_PAGE_TITLE = "Terms and Conditions — Flash Movies";

/** `<title>` text in apps/web/index.html before a route replaces it. */
export const SHELL_PAGE_TITLE = "Flash Movies";

/** Blank and the pristine shell title both mean the page has not set a title yet. */
function titleIfSet(title: string): string {
  const trimmed = title.trim();
  return trimmed === SHELL_PAGE_TITLE ? "" : trimmed;
}

const ASYNC_TITLE_PATHS = new Set(["/movie-info", "/full-movie"]);

/**
 * Route matching ignores trailing slashes and case. `page_location` drops a
 * trailing slash (except `/`) and keeps the query string.
 */
export function normalizeRoutePath(pathname: string): string {
  let path = pathname.trim().toLowerCase();
  if (!path.startsWith("/")) path = `/${path}`;
  path = path.replace(/\/+$/, "");
  return path === "" ? "/" : path;
}

export interface GaPageView {
  page_title: string;
  page_location: string;
  page_referrer?: string;
}

export interface ActivePage {
  page_title: string;
  page_location: string;
}

interface PendingRoute {
  key: string;
  pathname: string;
  search: string;
  startedTitle: string;
}

export interface Pushable {
  length: number;
  push: (...args: unknown[]) => number;
  __fmHistoryFiltered?: boolean;
}

export function routeKey(pathname: string, search: string): string {
  return `${normalizeRoutePath(pathname)}${normalizeSearch(search)}`;
}

/**
 * Locations that leave the screen immediately. Analytics skips the page_view
 * so the destination is the only hit.
 */
export function isPageViewRedirect(pathname: string, search: string): boolean {
  if (normalizeRoutePath(pathname) !== "/list-items") return false;
  const params = new URLSearchParams(
    normalizeSearch(search).replace(/^\?/, ""),
  );
  return !params.get("type") || !params.get("search");
}

function normalizeSearch(search: string): string {
  if (!search) return "";
  const hash = search.indexOf("#");
  const withoutHash = hash >= 0 ? search.slice(0, hash) : search;
  if (!withoutHash) return "";
  return withoutHash.startsWith("?") ? withoutHash : `?${withoutHash}`;
}

/** Full URL without a fragment. GA4 drops `page_location` values that are not absolute. */
export function toPageLocation(
  origin: string,
  pathname: string,
  search: string,
): string {
  const base = origin.replace(/\/+$/, "");
  const rawPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const path = stripTrailingSlashPath(rawPath);
  return `${base}${path}${normalizeSearch(search)}`;
}

export function isAsyncTitleRoute(pathname: string): boolean {
  return ASYNC_TITLE_PATHS.has(normalizeRoutePath(pathname));
}

/** `pagehide`, or a tab moving to the background, should send a pending hit once. */
export function shouldFlushForPageExit(
  type: "pagehide" | "visibilitychange",
  visibilityState?: string,
): boolean {
  if (type === "pagehide") return true;
  return visibilityState === "hidden";
}

/**
 * Title used when the document title is still empty or still belongs to the
 * previous route. Strings for screens that set `<Meta>` match those titles.
 */
export function fallbackPageTitle(pathname: string, search: string): string {
  const params = new URLSearchParams(
    normalizeSearch(search).replace(/^\?/, ""),
  );

  switch (normalizeRoutePath(pathname)) {
    case "/":
      return HOME_PAGE_TITLE;
    case "/list-items": {
      const formatted = formatTitle(params.get("title"))?.trim();
      return formatted
        ? `${formatted} - Flash Movies`
        : "Browse — Flash Movies";
    }
    case "/movie-info":
      return "Movie — Flash Movies";
    case "/full-movie":
      return "Watch — Flash Movies";
    case "/watchlist":
      return "My Watchlist - Flash Movies";
    case "/terms-and-conditions":
      return TERMS_PAGE_TITLE;
    case "/pro-plan-terms-and-conditions":
      return "Pro Plan Terms — Flash Movies";
    case "/frequently-asked-questions":
      return FAQ_PAGE_TITLE;
    case "/auth/login":
      return "Login — Flash Movies";
    case "/auth/register":
      return "Create Account — Flash Movies";
    case "/auth/logout":
      return "Logout — Flash Movies";
    case "/payments/plans":
      return "Plans — Flash Movies";
    case "/payments/remove-pro":
      return "Remove Pro — Flash Movies";
    default:
      return NOT_FOUND_PAGE_TITLE;
  }
}

export function historyChangeEventName(payload: unknown): string | null {
  if (payload == null || typeof payload !== "object") return null;
  if (!("event" in payload)) return null;
  const name = (payload as { event?: unknown }).event;
  if (name === "gtm.historyChange" || name === "gtm.historyChange-v2") {
    return name;
  }
  return null;
}

/**
 * Name of a GA event carried on a dataLayer push, if this push is one.
 * `gtm.*` messages are internal and are not hits.
 */
export function gaEventNameFromDataLayerArgs(args: unknown[]): string | null {
  const payload = args.length === 1 ? args[0] : null;
  if (payload != null && typeof payload === "object") {
    const command = (payload as { 0?: unknown })[0];
    if (command === "event") {
      const name = (payload as { 1?: unknown })[1];
      return typeof name === "string" && name ? name : null;
    }
    if ("event" in payload) {
      const name = (payload as { event?: unknown }).event;
      if (typeof name !== "string" || !name || name.startsWith("gtm.")) return null;
      return name;
    }
  }
  if (args[0] === "event" && typeof args[1] === "string" && args[1]) return args[1];
  return null;
}

/**
 * Drop enhanced-measurement history page views. Other event pushes count as
 * GA hits so an active session is not treated as idle.
 */
export function suppressAutomaticHistoryPageViews(dataLayer: Pushable): void {
  if (dataLayer.__fmHistoryFiltered) return;
  const inner = dataLayer.push.bind(dataLayer);
  dataLayer.push = (...args: unknown[]) => {
    if (args.length === 1 && historyChangeEventName(args[0])) {
      return dataLayer.length;
    }
    observeGaDataLayerPush(args);
    return inner(...args);
  };
  dataLayer.__fmHistoryFiltered = true;
}

export function withActivePageParams(
  eventName: string,
  params: Record<string, unknown> | undefined,
  page: ActivePage | null,
): Record<string, unknown> {
  const next = { ...(params ?? {}) };
  if (eventName === "page_view" || !page) return next;
  if (next.page_location == null || next.page_location === "") {
    next.page_location = page.page_location;
  }
  if (next.page_title == null || next.page_title === "") {
    next.page_title = page.page_title;
  }
  return next;
}

export function createPageViewModel(origin: string) {
  let sentKey: string | null = null;
  let previousLocation: string | null = null;
  let pending: PendingRoute | null = null;
  let skippedKey: string | null = null;

  function emit(pathname: string, search: string, title: string): GaPageView {
    const page_title = title.trim() || fallbackPageTitle(pathname, search);
    const page_location = toPageLocation(origin, pathname, search);
    const command: GaPageView = { page_title, page_location };
    if (previousLocation) command.page_referrer = previousLocation;
    previousLocation = page_location;
    sentKey = routeKey(pathname, search);
    pending = null;
    return command;
  }

  return {
    isPending(): boolean {
      return pending !== null;
    },

    /**
     * One command per location. Sync routes send immediately with the known
     * title. Detail routes wait until `onTitle` or `flush`.
     */
    /**
     * The location is being replaced. Flush a different pending route, and
     * do not emit a page_view for this one.
     */
    skipRedirect(pathname: string, search: string): GaPageView[] {
      const key = routeKey(pathname, search);
      const commands: GaPageView[] = [];
      if (pending && pending.key !== key) {
        commands.push(
          emit(
            pending.pathname,
            pending.search,
            fallbackPageTitle(pending.pathname, pending.search),
          ),
        );
      } else if (pending && pending.key === key) {
        pending = null;
      }
      skippedKey = key;
      return commands;
    },

    onRoute(
      pathname: string,
      search: string,
      documentTitle: string,
    ): GaPageView[] {
      const key = routeKey(pathname, search);
      const commands: GaPageView[] = [];

      if (skippedKey === key) {
        skippedKey = null;
        return commands;
      }
      skippedKey = null;

      if (pending && pending.key !== key) {
        commands.push(
          emit(
            pending.pathname,
            pending.search,
            fallbackPageTitle(pending.pathname, pending.search),
          ),
        );
      }

      if (sentKey === key) return commands;

      if (!isAsyncTitleRoute(pathname)) {
        commands.push(emit(pathname, search, fallbackPageTitle(pathname, search)));
        return commands;
      }

      pending = {
        key,
        pathname,
        search,
        startedTitle: titleIfSet(documentTitle),
      };
      return commands;
    },

    onTitle(
      documentTitle: string,
      source: "document" | "signal" = "document",
    ): GaPageView | null {
      if (!pending) return null;
      const trimmed = documentTitle.trim();
      // A document observation of the shell title is the initial `<title>`, same as blank.
      // A signal may use that same string as the page's real title.
      const title = source === "signal" ? trimmed : titleIfSet(trimmed);
      if (!title) return null;
      // A document mutation can still be the previous route's title. An
      // explicit signal from the detail page is the title for this location.
      if (source !== "signal" && title === pending.startedTitle) return null;
      if (normalizeRoutePath(pending.pathname) !== "/" && title === HOME_PAGE_TITLE) {
        return null;
      }
      return emit(pending.pathname, pending.search, title);
    },

    flush(): GaPageView | null {
      if (!pending) return null;
      return emit(
        pending.pathname,
        pending.search,
        fallbackPageTitle(pending.pathname, pending.search),
      );
    },
  };
}

export type PageViewModel = ReturnType<typeof createPageViewModel>;

export interface DetailTitleSignal {
  key: string;
  title: string;
}

let retainedDetailTitle: DetailTitleSignal | null = null;
const detailTitleListeners = new Set<(signal: DetailTitleSignal) => void>();

/** Detail pages call this when the real title is known, or the load has failed. */
export function signalDetailTitle(
  pathname: string,
  search: string,
  title: string,
): void {
  const trimmed = title.trim();
  if (!trimmed) return;
  const signal = { key: routeKey(pathname, search), title: trimmed };
  retainedDetailTitle = signal;
  for (const listener of detailTitleListeners) listener(signal);
}

export function readDetailTitle(pathname: string, search: string): string | null {
  if (!retainedDetailTitle) return null;
  if (retainedDetailTitle.key !== routeKey(pathname, search)) return null;
  return retainedDetailTitle.title;
}

export function subscribeDetailTitle(
  listener: (signal: DetailTitleSignal) => void,
): () => void {
  detailTitleListeners.add(listener);
  return () => {
    detailTitleListeners.delete(listener);
  };
}

let activePage: ActivePage | null = null;
let configured = false;
let scriptRequested = false;
let pageHideBound = false;
let webVitalsStarted = false;
let singleton: PageViewModel | null = null;
let userPropertiesQueued = false;
let landingPending = true;
let lastGaHitAt = 0;
let lastActivityCheckAt = 0;
let renewingSession = false;
/** Set on `pagehide` / hidden tabs so unload CLS cannot start a new session. */
let gaPageExiting = false;
let configuredMeasurementId = GA_MEASUREMENT_ID;
/**
 * Custom events sent before this document's first page_view. Detail routes
 * hold their page_view until the title is known, and an event queued in that
 * window (pwa_launch on a standalone launch, for example) would otherwise be
 * the first hit of the session, ahead of its landing page_view.
 */
let preLandingEvents: Array<[string, Record<string, unknown> | undefined]> = [];
const MAX_PRE_LANDING_EVENTS = 50;

/** Timestamp of the last page_view, GA event, or in-session user activity. */
export function noteGaHit(now: number = Date.now()): void {
  lastGaHitAt = now;
}

/** Lets tests simulate another keep-alive after the 10s activity throttle. */
export function clearActivityThrottleForTests(): void {
  lastActivityCheckAt = 0;
}

export function resetGaRuntimeForTests(): void {
  configured = false;
  scriptRequested = false;
  pageHideBound = false;
  webVitalsStarted = false;
  userPropertiesQueued = false;
  landingPending = true;
  lastGaHitAt = 0;
  lastActivityCheckAt = 0;
  renewingSession = false;
  gaPageExiting = false;
  configuredMeasurementId = GA_MEASUREMENT_ID;
  preLandingEvents = [];
  activePage = null;
  singleton = null;
  if (typeof window !== "undefined") {
    delete (window as Window & { gtag?: unknown }).gtag;
  }
}

export function getActivePage(): ActivePage | null {
  return activePage;
}

export function setActivePage(page: ActivePage): void {
  activePage = { page_title: page.page_title, page_location: page.page_location };
}

export function getPageViewModel(): PageViewModel {
  if (!singleton) singleton = createPageViewModel(window.location.origin);
  return singleton;
}

export interface WebVitalMetric {
  name: string;
  delta: number;
  id: string;
}

interface WebVitalsModule {
  onCLS: (callback: (metric: WebVitalMetric) => void) => void;
  onFCP: (callback: (metric: WebVitalMetric) => void) => void;
  onLCP: (callback: (metric: WebVitalMetric) => void) => void;
  onTTFB: (callback: (metric: WebVitalMetric) => void) => void;
  onFID?: (callback: (metric: WebVitalMetric) => void) => void;
}

function dataLayer(): unknown[] {
  window.dataLayer = window.dataLayer || [];
  return window.dataLayer;
}

/**
 * True when gtag.js will execute this dataLayer entry as a command
 * (`js` / `config` / `event`). A real Array is not a command: the
 * library checks `Array.isArray` first and treats those entries as
 * function calls, even if a `callee` property was added to imitate
 * `arguments`.
 */
export function gtagWillRunCommand(value: unknown): boolean {
  if (Array.isArray(value) || value == null || typeof value !== "object") {
    return false;
  }
  const command = value as { length?: number; 0?: unknown };
  const isArguments =
    Object.prototype.toString.call(value) === "[object Arguments]" ||
    Object.prototype.hasOwnProperty.call(value, "callee");
  return Boolean(isArguments && command.length && typeof command[0] === "string");
}

/**
 * Queue one gtag command as this function's `arguments` object.
 * Built with `new Function` so the bundler cannot rewrite it into an
 * array push. gtag.js ignores arrays (the `callee` workaround included).
 */
const queueGtag = new Function(
  "window.dataLayer = window.dataLayer || []; window.dataLayer.push(arguments);",
) as (...parts: unknown[]) => void;

/**
 * Always assign our wrapper. gtag.js replaces window.gtag on load, and
 * that official function would skip session renewal and page params.
 */
export function installGtagFunction(): void {
  const gtag = (
    command: string,
    target?: string | Date,
    params?: Record<string, unknown>,
  ) => {
    if (
      command === "event" &&
      typeof target === "string" &&
      target !== "page_view" &&
      !getActivePage()
    ) {
      // No page_view yet in this document: hold the event so the landing
      // page_view is the session's first hit. Released by dispatchPageView.
      if (preLandingEvents.length < MAX_PRE_LANDING_EVENTS) {
        preLandingEvents.push([target, params]);
      }
      return;
    }
    if (command === "event" && typeof target === "string") recordGaEvent();
    if (
      command === "event" &&
      typeof target === "string" &&
      target !== "page_view"
    ) {
      queueGtag(
        "event",
        target,
        withActivePageParams(target, params, getActivePage()),
      );
      return;
    }
    if (params !== undefined) queueGtag(command, target, params);
    else if (target !== undefined) queueGtag(command, target);
    else queueGtag(command);
  };
  window.gtag = gtag;
}

/** Queue held events right after the first page_view, with its page params. */
function releasePreLandingEvents(): void {
  if (!preLandingEvents.length) return;
  const held = preLandingEvents;
  preLandingEvents = [];
  const page = getActivePage();
  for (const [name, params] of held) {
    queueGtag("event", name, withActivePageParams(name, params, page));
  }
}

function flushPendingPageView(measurementId: string): void {
  const command = getPageViewModel().flush();
  if (command) dispatchPageView(command, measurementId);
}

const SESSION_ACTIVITY_EVENTS = ["pointerdown", "keydown", "scroll", "touchstart"] as const;

/** Hidden or unloading tabs must not start a new GA session. */
export function isGaDocumentHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

/**
 * True while the tab is hidden or the document is unloading. `web-vitals@3`
 * reports final CLS on `pagehide`, which can run while `visibilityState` is
 * still `visible`.
 */
export function isGaPageExiting(): boolean {
  return gaPageExiting || isGaDocumentHidden();
}

/**
 * True when a late event on a hidden or unloading tab would otherwise renew
 * an expired session. Active-tab navigation and events still renew as usual.
 */
export function shouldSkipHiddenExpiredGaSession(now: number = Date.now()): boolean {
  return isGaPageExiting() && shouldRenewGaSession(now, lastGaHitAt);
}

function maybeRenewSession(measurementId: string): void {
  if (isGaPageExiting()) return;
  if (!shouldRenewGaSession(Date.now(), lastGaHitAt)) return;
  const page = getActivePage();
  if (!page?.page_title.trim() || !page.page_location) return;
  dispatchPageView(
    { page_title: page.page_title, page_location: page.page_location },
    measurementId,
    { sessionStart: true },
  );
}

/**
 * A GA event keeps the session alive. If the idle gap already passed, send
 * the landing page_view before that event starts a session with no page.
 * Hidden/unloading tabs skip that renewal: web-vitals `onCLS` fires on
 * `visibilitychange: hidden` and on `pagehide`, and a page_view queued then
 * is not a beacon and would open an Unassigned session with no `session_start`.
 */
function recordGaEvent(): void {
  if (renewingSession) return;
  const now = Date.now();
  if (shouldRenewGaSession(now, lastGaHitAt)) {
    if (isGaPageExiting()) return;
    renewingSession = true;
    try {
      maybeRenewSession(configuredMeasurementId);
    } finally {
      renewingSession = false;
    }
    return;
  }
  noteGaHit(now);
}

function observeGaDataLayerPush(args: unknown[]): void {
  if (!gaEventNameFromDataLayerArgs(args)) return;
  recordGaEvent();
}

function onUserActivity(measurementId: string): void {
  const now = Date.now();
  const effect = sessionActivityEffect(now, lastGaHitAt, lastActivityCheckAt);
  if (effect === "ignore") return;
  lastActivityCheckAt = now;
  if (effect === "renew") {
    maybeRenewSession(measurementId);
    return;
  }
  // "refresh" only throttles these checks. A scroll or click is not a GA
  // collect, so lastGaHitAt stays at the last real hit. Otherwise a user
  // who keeps scrolling past 30 minutes would miss the renewal page_view,
  // and the next event would start a session with no landing page.
}

function bindPageHide(measurementId: string): void {
  if (pageHideBound) return;
  pageHideBound = true;
  // Capture so this runs before web-vitals' own pagehide CLS report.
  window.addEventListener(
    "pagehide",
    () => {
      gaPageExiting = true;
      if (shouldFlushForPageExit("pagehide")) flushPendingPageView(measurementId);
    },
    true,
  );
  window.addEventListener(
    "pageshow",
    () => {
      gaPageExiting = false;
    },
    true,
  );
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") gaPageExiting = true;
      if (document.visibilityState === "visible") gaPageExiting = false;
      if (shouldFlushForPageExit("visibilitychange", document.visibilityState)) {
        flushPendingPageView(measurementId);
      }
      if (document.visibilityState === "visible") maybeRenewSession(measurementId);
    });
  }
  if (typeof window.addEventListener === "function") {
    for (const eventName of SESSION_ACTIVITY_EVENTS) {
      window.addEventListener(eventName, () => onUserActivity(measurementId), {
        capture: true,
        passive: true,
      });
    }
  }
}

/**
 * Report a web-vital to GA. CLS is delivered when the tab hides or unloads;
 * after the session idle gap that hit must not call gtag, or `recordGaEvent`
 * would try to open a new session during teardown.
 */
export function reportWebVital(metric: WebVitalMetric): void {
  const page = getActivePage();
  if (!page || typeof window === "undefined" || typeof window.gtag !== "function") {
    return;
  }
  if (shouldSkipHiddenExpiredGaSession()) return;
  window.gtag(
    "event",
    metric.name,
    withActivePageParams(
      metric.name,
      {
        event_category: "Web Vitals",
        event_label: metric.id,
        value: Math.round(
          metric.name === "CLS" ? metric.delta * 1000 : metric.delta,
        ),
        non_interaction: true,
      },
      page,
    ),
  );
}

function startWebVitals(): void {
  if (webVitalsStarted) return;
  webVitalsStarted = true;
  const specifier = "https://unpkg.com/web-vitals@3/dist/web-vitals.js";
  const load = new Function(
    "specifier",
    "return import(specifier)",
  ) as (specifier: string) => Promise<WebVitalsModule>;

  void load(specifier)
    .then((mod) => {
      mod.onCLS(reportWebVital);
      mod.onFCP(reportWebVital);
      mod.onLCP(reportWebVital);
      mod.onTTFB(reportWebVital);
      mod.onFID?.(reportWebVital);
    })
    .catch(() => {});
}

export function armGaScript(measurementId: string): void {
  if (scriptRequested || typeof document === "undefined") return;
  scriptRequested = true;
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
  script.addEventListener("load", () => {
    const layer = dataLayer() as unknown as Pushable;
    suppressAutomaticHistoryPageViews(layer);
    startWebVitals();
    installGtagFunction();
  });
  document.head.appendChild(script);
}

function browserNavigator(): { webdriver?: boolean; userAgent?: string } | null {
  if (typeof window === "undefined" || !window.navigator) return null;
  return window.navigator;
}

function readStorage(): FirstTouchStorage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function collectLandingParams(): LandingParams {
  const referrer = typeof document !== "undefined" ? document.referrer || "" : "";
  const pathname = typeof window !== "undefined" ? window.location?.pathname || "/" : "/";
  const search = typeof window !== "undefined" ? window.location?.search || "" : "";
  const userAgent = browserNavigator()?.userAgent || "";
  return buildLandingParams({
    referrer,
    landingPath: normalizeRoutePath(pathname),
    search,
    userAgent,
  });
}

function queueFirstTouchUserProperties(): void {
  if (userPropertiesQueued) return;
  userPropertiesQueued = true;
  const landing = collectLandingParams();
  const today = new Date().toISOString().slice(0, 10);
  const touch = loadOrCreateFirstTouch(
    readStorage(),
    {
      referrer_host: landing.referrer_host,
      landing_path: landing.landing_path,
    },
    today,
  );
  queueGtag("set", "user_properties", {
    first_referrer_host: touch.first_referrer_host,
    first_landing_path: touch.first_landing_path,
  });
}

export function ensureGaConfig(measurementId: string = GA_MEASUREMENT_ID): void {
  if (isHeadlessAnalyticsClient(browserNavigator())) return;
  configuredMeasurementId = measurementId;
  installGtagFunction();
  bindPageHide(measurementId);
  if (configured) return;
  configured = true;
  // `js` then `config` must be queued before the library runs. Page views are
  // queued after this and before the script is inserted. page_location on
  // config means a session_start from config still has a landing page.
  queueGtag("js", new Date());
  queueGtag("config", measurementId, gaConfigParams());
  queueFirstTouchUserProperties();
}

function gaConfigParams(): Record<string, unknown> {
  const params: Record<string, unknown> = { send_page_view: false };
  if (typeof window === "undefined" || !window.location) return params;
  const pathname = window.location.pathname || "/";
  const search = window.location.search || "";
  const origin = window.location.origin || "";
  if (origin) {
    params.page_location = toPageLocation(origin, pathname, search);
    const observed =
      typeof document !== "undefined" ? titleIfSet(document.title) : "";
    const title = observed || fallbackPageTitle(pathname, search);
    params.page_title = title;
  }
  const referrer =
    typeof document !== "undefined" ? (document.referrer || "").trim() : "";
  if (referrer) params.page_referrer = referrer;
  return params;
}

export function dispatchPageView(
  command: GaPageView,
  measurementId: string = GA_MEASUREMENT_ID,
  options?: { sessionStart?: boolean },
): void {
  if (isHeadlessAnalyticsClient(browserNavigator())) return;
  if (!command.page_title.trim() || !command.page_location) return;
  ensureGaConfig(measurementId);
  setActivePage(command);
  const params: Record<string, unknown> = {
    page_title: command.page_title,
    page_location: command.page_location,
  };
  if (command.page_referrer) params.page_referrer = command.page_referrer;
  if (options?.sessionStart || landingPending) {
    Object.assign(params, collectLandingParams());
    landingPending = false;
  }
  noteGaHit();
  // Enhanced measurement (scroll, for example) reads document.title. The
  // manual page_view already carries page_title, but those automatic hits
  // do not. Fill a blank title before gtag.js loads.
  if (typeof document !== "undefined" && !titleIfSet(document.title)) {
    document.title = command.page_title;
  }
  queueGtag("event", "page_view", params);
  releasePreLandingEvents();
  // Load gtag.js only after the page_view is queued so it is processed before
  // enhanced-measurement events from this startup.
  armGaScript(measurementId);
}
