import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  STATIC_CACHE,
  bindServiceWorker,
  classifyRequest,
  fulfillCacheAction,
  isHashedStaticAsset,
  purgeOldCaches,
  type CachesLike,
  type SwRuntime,
  type WorkerEvent,
  type WorkerLike,
} from "../../src/pwa/swPolicy.ts";

const ORIGIN = "https://flashmovies.xyz";

function shape(
  url: string,
  extra: Partial<{ method: string; mode: string; destination: string }> = {},
) {
  return {
    url,
    method: extra.method ?? "GET",
    mode: extra.mode ?? "cors",
    destination: extra.destination ?? "",
  };
}

function memoryCaches() {
  const stores = new Map<string, Map<string, Response>>();
  let opens = 0;
  const caches: CachesLike = {
    async open(name: string) {
      opens += 1;
      let bucket = stores.get(name);
      if (!bucket) {
        bucket = new Map();
        stores.set(name, bucket);
      }
      return {
        async match(request: Request) {
          const hit = bucket?.get(request.url);
          return hit ? hit.clone() : undefined;
        },
        async put(request: Request, response: Response) {
          bucket?.set(request.url, response.clone());
        },
      };
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name: string) {
      return stores.delete(name);
    },
  };
  return {
    caches,
    stores,
    get opens() {
      return opens;
    },
  };
}

function throwingCaches(): CachesLike {
  return {
    async open() {
      throw new Error("cache opened");
    },
    async keys() {
      return [];
    },
    async delete() {
      return false;
    },
  };
}

describe("service worker request policy", () => {
  it("treats navigations and html as network-only and does not cache them", async () => {
    assert.equal(classifyRequest(shape(`${ORIGIN}/`, { mode: "navigate", destination: "document" }), ORIGIN), "network-only");
    assert.equal(
      classifyRequest(shape(`${ORIGIN}/movie-info?type=movie&id=550`, { mode: "navigate", destination: "document" }), ORIGIN),
      "network-only",
    );
    assert.equal(classifyRequest(shape(`${ORIGIN}/index.html`), ORIGIN), "network-only");
    assert.equal(classifyRequest(shape(`${ORIGIN}/full-movie?type=tv&id=1396`, { destination: "document" }), ORIGIN), "network-only");

    let fetched = 0;
    const runtime: SwRuntime = {
      origin: ORIGIN,
      fetch: async () => {
        fetched += 1;
        return new Response("<!doctype html><html></html>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      },
      caches: throwingCaches(),
    };
    const response = await fulfillCacheAction("network-only", new Request(`${ORIGIN}/`), runtime);
    assert.equal(fetched, 1);
    assert.match(await response.text(), /doctype html/);
  });

  it("does not intercept API, TMDB, auth, payment, or other cross-origin requests", () => {
    const bypass = [
      "https://api.themoviedb.org/3/movie/550",
      "https://image.tmdb.org/t/p/w500/abc.jpg",
      "https://checkout.stripe.com/c/pay/cs_test",
      "https://www.google-analytics.com/g/collect",
      "https://www.googletagmanager.com/gtag/js",
      `${ORIGIN}/api/v1/auth/login`,
      `${ORIGIN}/auth/login`,
      `${ORIGIN}/payments/plans`,
      `${ORIGIN}/robots.txt`,
      `${ORIGIN}/sitemap.xml`,
      `${ORIGIN}/sw.js`,
      `${ORIGIN}/manifest.webmanifest`,
      `${ORIGIN}/icons/icon-192.png`,
      `${ORIGIN}/assets/icon-192.png`,
      `${ORIGIN}/assets/app.js`,
    ];
    for (const url of bypass) {
      assert.equal(classifyRequest(shape(url), ORIGIN), "bypass", url);
    }
    assert.equal(
      classifyRequest(shape(`${ORIGIN}/auth/login`, { mode: "navigate", destination: "document" }), ORIGIN),
      "bypass",
    );
    assert.equal(
      classifyRequest(shape(`${ORIGIN}/payments/plans`, { mode: "navigate", destination: "document" }), ORIGIN),
      "bypass",
    );
    assert.equal(classifyRequest(shape(`${ORIGIN}/assets/index-AbCdEf12.js`, { method: "POST" }), ORIGIN), "bypass");
  });

  it("caches only hashed static assets and refuses html responses", async () => {
    assert.equal(isHashedStaticAsset("/assets/index-AbCdEf12.js"), true);
    assert.equal(isHashedStaticAsset("/assets/axios-DiFf8n2s.css"), true);
    assert.equal(isHashedStaticAsset("/assets/icon-192.png"), false);
    assert.equal(isHashedStaticAsset("/sw.js"), false);
    assert.equal(classifyRequest(shape(`${ORIGIN}/assets/index-AbCdEf12.js`), ORIGIN), "cache-hashed");

    const store = memoryCaches();
    const url = `${ORIGIN}/assets/index-AbCdEf12.js`;
    let fetches = 0;
    const runtime: SwRuntime = {
      origin: ORIGIN,
      caches: store.caches,
      fetch: async () => {
        fetches += 1;
        return new Response("function ok(){return 1}", {
          status: 200,
          headers: { "content-type": "application/javascript" },
        });
      },
    };
    const request = new Request(url);
    const first = await fulfillCacheAction("cache-hashed", request, runtime);
    assert.equal(await first.text(), "function ok(){return 1}");
    assert.equal(fetches, 1);
    const second = await fulfillCacheAction("cache-hashed", request, runtime);
    assert.equal(await second.text(), "function ok(){return 1}");
    assert.equal(fetches, 1);

    const htmlRuntime: SwRuntime = {
      origin: ORIGIN,
      caches: store.caches,
      fetch: async () =>
        new Response("<!doctype html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    };
    const htmlUrl = `${ORIGIN}/assets/bad-AbCdEf12.js`;
    await fulfillCacheAction("cache-hashed", new Request(htmlUrl), htmlRuntime);
    assert.equal(store.stores.get(STATIC_CACHE)?.has(htmlUrl), false);

    const errorRuntime: SwRuntime = {
      origin: ORIGIN,
      caches: store.caches,
      fetch: async () => new Response("nope", { status: 500, headers: { "content-type": "text/plain" } }),
    };
    const errorUrl = `${ORIGIN}/assets/err-AbCdEf12.js`;
    const error = await fulfillCacheAction("cache-hashed", new Request(errorUrl), errorRuntime);
    assert.equal(error.status, 500);
    assert.equal(store.stores.get(STATIC_CACHE)?.has(errorUrl), false);
  });

  it("serves a cached hashed asset without calling the network", async () => {
    const store = memoryCaches();
    const url = `${ORIGIN}/assets/index-AbCdEf12.js`;
    const cache = await store.caches.open(STATIC_CACHE);
    await cache.put(new Request(url), new Response("cached-bytes", { status: 200 }));
    const runtime: SwRuntime = {
      origin: ORIGIN,
      caches: store.caches,
      fetch: async () => {
        throw new Error("offline");
      },
    };
    const response = await fulfillCacheAction("cache-hashed", new Request(url), runtime);
    assert.equal(await response.text(), "cached-bytes");
  });

  it("skipWaiting on install, claims clients, and drops older caches", async () => {
    const store = memoryCaches();
    store.stores.set("flashmovies-static-v0", new Map());
    store.stores.set(STATIC_CACHE, new Map());
    let skipWaits = 0;
    let claims = 0;
    const listeners = new Map<string, ((event: WorkerEvent) => void)[]>();
    const worker: WorkerLike = {
      location: { origin: ORIGIN },
      skipWaiting() {
        skipWaits += 1;
      },
      clients: {
        claim() {
          claims += 1;
        },
      },
      addEventListener(type, listener) {
        const list = listeners.get(type) ?? [];
        list.push(listener);
        listeners.set(type, list);
      },
    };
    const runtime: SwRuntime = {
      origin: ORIGIN,
      caches: store.caches,
      fetch: async () => new Response("ok"),
    };
    bindServiceWorker(worker, runtime);

    const installWaits: Promise<unknown>[] = [];
    for (const listener of listeners.get("install") ?? []) {
      listener({ waitUntil(promise) { installWaits.push(promise); } });
    }
    await Promise.all(installWaits);
    assert.equal(skipWaits, 1);

    const activateWaits: Promise<unknown>[] = [];
    for (const listener of listeners.get("activate") ?? []) {
      listener({ waitUntil(promise) { activateWaits.push(promise); } });
    }
    await Promise.all(activateWaits);
    assert.equal(claims, 1);
    assert.deepEqual(await store.caches.keys(), [STATIC_CACHE]);

    for (const listener of listeners.get("message") ?? []) {
      listener({ data: "SKIP_WAITING" });
    }
    assert.equal(skipWaits, 2);

    let responded = false;
    for (const listener of listeners.get("fetch") ?? []) {
      listener({
        request: new Request("https://api.themoviedb.org/3/movie/550"),
        respondWith() {
          responded = true;
        },
      });
    }
    assert.equal(responded, false);

    const assetWaits: Promise<Response>[] = [];
    for (const listener of listeners.get("fetch") ?? []) {
      listener({
        request: new Request(`${ORIGIN}/assets/index-AbCdEf12.js`),
        respondWith(response) {
          assetWaits.push(response);
        },
      });
    }
    assert.equal(assetWaits.length, 1);
    assert.equal(await (await assetWaits[0]).text(), "ok");
    await purgeOldCaches(store.caches);
    assert.deepEqual([...store.stores.keys()], [STATIC_CACHE]);
  });
});
