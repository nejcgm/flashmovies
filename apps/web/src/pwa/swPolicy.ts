/**
 * Conservative service-worker policy.
 *
 * Navigations and HTML are network-only and never written to Cache Storage,
 * so a bad deploy cannot pin index.html. API, TMDB, auth, and payment
 * requests are not intercepted. Only content-hashed /assets files are cached.
 * Install calls skipWaiting and activate claims clients and drops other caches.
 */

export const STATIC_CACHE = "flashmovies-static-v1";

const HASHED_EXTENSIONS = new Set([
  "js",
  "mjs",
  "css",
  "woff",
  "woff2",
  "ttf",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "svg",
  "webp",
  "ico",
]);

export type CacheAction = "bypass" | "network-only" | "cache-hashed";

export interface CacheRequestShape {
  url: string;
  method: string;
  mode: string;
  destination: string;
}

export interface CacheLike {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

export interface CachesLike {
  open(name: string): Promise<CacheLike>;
  keys(): Promise<string[]>;
  delete(name: string): Promise<boolean>;
}

export interface SwRuntime {
  origin: string;
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  caches: CachesLike;
}

export interface WorkerEvent {
  request?: Request;
  data?: unknown;
  waitUntil?(promise: Promise<unknown>): void;
  respondWith?(response: Promise<Response>): void;
}

export interface WorkerLike {
  skipWaiting(): void | Promise<void>;
  clients: { claim(): void | Promise<void> };
  location: { origin: string };
  addEventListener(type: string, listener: (event: WorkerEvent) => void): void;
}

const SENSITIVE_HOST =
  /(^|\.)((themoviedb|tmdb)\.org|stripe\.com|paypal\.com|google-analytics\.com|googletagmanager\.com)$/i;

export function isHashedStaticAsset(pathname: string): boolean {
  if (!pathname.startsWith("/assets/")) return false;
  const file = pathname.slice("/assets/".length);
  if (!file || file.includes("/")) return false;
  const dot = file.lastIndexOf(".");
  if (dot <= 0) return false;
  const ext = file.slice(dot + 1).toLowerCase();
  if (!HASHED_EXTENSIONS.has(ext)) return false;
  const base = file.slice(0, dot);
  const dash = base.lastIndexOf("-");
  if (dash <= 0) return false;
  const hash = base.slice(dash + 1);
  return /^[A-Za-z0-9_-]{8,}$/.test(hash);
}

function isSensitiveUrl(url: URL): boolean {
  if (SENSITIVE_HOST.test(url.hostname)) return true;
  const path = url.pathname;
  if (path === "/api" || path.startsWith("/api/")) return true;
  if (path === "/auth" || path.startsWith("/auth/")) return true;
  if (path === "/payments" || path.startsWith("/payments/")) return true;
  return false;
}

function isHtmlPath(pathname: string): boolean {
  return pathname === "/" || pathname === "/index.html" || pathname.endsWith(".html");
}

export function classifyRequest(input: CacheRequestShape, origin: string): CacheAction {
  let url: URL;
  try {
    url = new URL(input.url);
  } catch {
    return "bypass";
  }
  if (input.method !== "GET") return "bypass";
  if (url.origin !== origin) return "bypass";
  if (isSensitiveUrl(url)) return "bypass";
  const navigation = input.mode === "navigate" || input.destination === "document";
  if (navigation || isHtmlPath(url.pathname)) return "network-only";
  if (isHashedStaticAsset(url.pathname)) return "cache-hashed";
  return "bypass";
}

function isCacheableAssetResponse(response: Response): boolean {
  if (response.status !== 200) return false;
  if (response.type === "opaque" || response.type === "opaqueredirect" || response.type === "error") {
    return false;
  }
  const contentType = response.headers.get("content-type") || "";
  if (/text\/html|application\/xhtml\+xml/i.test(contentType)) return false;
  return true;
}

export async function fulfillCacheAction(
  action: Exclude<CacheAction, "bypass">,
  request: Request,
  runtime: SwRuntime,
): Promise<Response> {
  if (action === "network-only") {
    return runtime.fetch(request);
  }
  const cache = await runtime.caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await runtime.fetch(request);
  if (isCacheableAssetResponse(response)) {
    await cache.put(request, response.clone());
  }
  return response;
}

export async function purgeOldCaches(caches: CachesLike): Promise<void> {
  const keys = await caches.keys();
  await Promise.all(
    keys.filter((key) => key !== STATIC_CACHE).map((key) => caches.delete(key)),
  );
}

export function bindServiceWorker(worker: WorkerLike, runtime: SwRuntime): void {
  worker.addEventListener("install", (event) => {
    const pending = Promise.resolve(worker.skipWaiting());
    event.waitUntil?.(pending);
  });

  worker.addEventListener("activate", (event) => {
    const pending = purgeOldCaches(runtime.caches).then(() => worker.clients.claim());
    event.waitUntil?.(pending);
  });

  worker.addEventListener("message", (event) => {
    if (event.data === "SKIP_WAITING") {
      void worker.skipWaiting();
    }
  });

  worker.addEventListener("fetch", (event) => {
    const request = event.request;
    if (!request || !event.respondWith) return;
    const action = classifyRequest(
      {
        url: request.url,
        method: request.method,
        mode: request.mode,
        destination: request.destination,
      },
      runtime.origin,
    );
    if (action === "bypass") return;
    event.respondWith(fulfillCacheAction(action, request, runtime));
  });
}
