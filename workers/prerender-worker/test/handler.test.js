import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { handleRequest } from "../src/index.js";
import { isIndexNowKeyPath } from "../src/routes.js";
import { fetchTmdbDetails, tmdbAuthorization } from "../src/tmdb.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fightClub = JSON.parse(
  readFileSync(join(__dirname, "fixtures", "tmdb-movie-550.json"), "utf8"),
);

function tmdbListResult(items = [{ id: 550, title: "Fight Club", poster_path: "/x.jpg" }]) {
  return new Response(JSON.stringify({ results: items }), {
    headers: { "content-type": "application/json" },
  });
}

/**
 * @param {object} [options]
 * @param {typeof fetch} [options.onUnexpected]
 */
function mockTmdbFetch(options = {}) {
  const { onUnexpected } = options;
  return async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.includes("api.themoviedb.org/3/movie/550")) {
      return new Response(JSON.stringify(fightClub), {
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("api.themoviedb.org")) {
      return tmdbListResult();
    }
    if (onUnexpected) return onUnexpected(input, init);
    throw new Error(`unexpected fetch ${url}`);
  };
}

function memoryCache() {
  const store = new Map();
  return {
    async match(request) {
      const stored = store.get(request.url);
      return stored ? stored.clone() : null;
    },
    async put(request, response) {
      store.set(request.url, response);
    },
  };
}

const env = {
  SITE_ORIGIN: "https://flashmovies.xyz",
  TMDB_API_KEY: "Bearer test-token",
  CACHE_TTL_SECONDS: "21600",
  HOME_CACHE_TTL_SECONDS: "86400",
};

describe("worker request handling", () => {
  it("301s trailing-slash movie and watch URLs without hitting origin", async () => {
    const fetchImpl = async () => {
      throw new Error("slashed movie URLs must not hit origin or TMDB");
    };
    const cases = [
      {
        from: "https://flashmovies.xyz/movie-info/?type=movie&id=550&utm_source=ig",
        to: "https://flashmovies.xyz/movie-info?type=movie&id=550&utm_source=ig",
        robots: null,
      },
      {
        from: "https://flashmovies.xyz/full-movie///?type=tv&id=1396",
        to: "https://flashmovies.xyz/full-movie?type=tv&id=1396",
        robots: "noindex",
      },
      {
        from: "https://flashmovies.xyz/Full-Movie/?type=movie&id=550",
        to: "https://flashmovies.xyz/Full-Movie?type=movie&id=550",
        robots: "noindex",
      },
    ];
    for (const userAgent of [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    ]) {
      for (const item of cases) {
        const response = await handleRequest(
          new Request(item.from, { headers: { "user-agent": userAgent } }),
          env,
          {},
          { fetch: fetchImpl, cache: memoryCache() },
        );
        assert.equal(response.status, 301, item.from);
        assert.equal(response.headers.get("location"), item.to, item.from);
        assert.equal(response.headers.get("x-flash-crawler"), null, item.from);
        assert.equal(response.headers.get("x-robots-tag"), item.robots, item.from);
        assert.equal(await response.text(), "", item.from);
      }
    }

    const head = await handleRequest(
      new Request("https://flashmovies.xyz/full-movie/?type=movie&id=550", {
        method: "HEAD",
        headers: {
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
      }),
      env,
      {},
      { fetch: fetchImpl, cache: memoryCache() },
    );
    assert.equal(head.status, 301);
    assert.equal(
      head.headers.get("location"),
      "https://flashmovies.xyz/full-movie?type=movie&id=550",
    );
    assert.equal(head.headers.get("x-robots-tag"), "noindex");
  });

  it("301s http and www to the https apex before crawler HTML", async () => {
    const fetchImpl = async () => {
      throw new Error("non-canonical host must not be rendered");
    };
    const googlebot =
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
    const browser =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
    const cases = [
      [
        "https://www.flashmovies.xyz/movie-info?type=movie&id=550",
        "https://flashmovies.xyz/movie-info?type=movie&id=550",
      ],
      [
        "http://flashmovies.xyz/movie-info?type=tv&id=1396",
        "https://flashmovies.xyz/movie-info?type=tv&id=1396",
      ],
      [
        "http://www.flashmovies.xyz/",
        "https://flashmovies.xyz/",
      ],
    ];
    for (const userAgent of [googlebot, browser]) {
      for (const [from, to] of cases) {
        const response = await handleRequest(
          new Request(from, { headers: { "user-agent": userAgent } }),
          env,
          {},
          { fetch: fetchImpl, cache: memoryCache() },
        );
        assert.equal(response.status, 301, from);
        assert.equal(response.headers.get("location"), to, from);
        assert.equal(response.headers.get("x-flash-crawler"), null, from);
      }
    }
  });

  it("301s /sitemap.xml/ to /sitemap.xml without hitting origin or crawler HTML", async () => {
    const fetchImpl = async () => {
      throw new Error("trailing-slash sitemaps must not hit origin or TMDB");
    };

    const response = await handleRequest(
      new Request("https://flashmovies.xyz/sitemap.xml/", {
        headers: {
          "user-agent":
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        },
      }),
      env,
      {},
      { fetch: fetchImpl, cache: memoryCache() },
    );

    assert.equal(response.status, 301);
    assert.equal(response.headers.get("location"), "https://flashmovies.xyz/sitemap.xml");
    assert.equal(response.headers.get("x-flash-crawler"), null);
    assert.equal(await response.text(), "");
  });

  it("301s child sitemap trailing slashes and still bypasses canonical sitemap.xml", async () => {
    let originHits = 0;
    const fetchImpl = async (input) => {
      originHits += 1;
      const url = typeof input === "string" ? input : input.url;
      assert.match(url, /\/sitemap\.xml$/);
      return new Response("<?xml version=\"1.0\"?><sitemapindex></sitemapindex>", {
        headers: { "content-type": "application/xml" },
      });
    };

    const slash = await handleRequest(
      new Request("https://flashmovies.xyz/sitemaps/static.xml/", {
        headers: { "user-agent": "Mozilla/5.0 Chrome/120.0.0.0" },
      }),
      env,
      {},
      { fetch: fetchImpl, cache: memoryCache() },
    );
    assert.equal(slash.status, 301);
    assert.equal(slash.headers.get("location"), "https://flashmovies.xyz/sitemaps/static.xml");
    assert.equal(originHits, 0);

    const canonical = await handleRequest(
      new Request("https://flashmovies.xyz/sitemap.xml", {
        headers: {
          "user-agent":
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        },
      }),
      env,
      {},
      { fetch: fetchImpl, cache: memoryCache() },
    );
    assert.equal(originHits, 1);
    assert.equal(canonical.status, 200);
    assert.equal(canonical.headers.get("x-flash-crawler"), null);
    assert.match(await canonical.text(), /sitemapindex/);
  });

  it("passes human browsers through to the SPA origin unchanged", async () => {
    const originHtml = "<!doctype html><title>SPA</title><div id='root'></div>";
    let originHits = 0;
    const fetchImpl = async (input) => {
      originHits += 1;
      const url = typeof input === "string" ? input : input.url;
      assert.match(url, /flashmovies\.xyz/);
      return new Response(originHtml, {
        headers: { "content-type": "text/html" },
      });
    };

    const response = await handleRequest(
      new Request("https://flashmovies.xyz/movie-info?type=movie&id=550", {
        headers: {
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
      }),
      env,
      {},
      { fetch: fetchImpl, cache: memoryCache() },
    );

    assert.equal(originHits, 1);
    assert.equal(await response.text(), originHtml);
    assert.equal(response.headers.get("x-flash-crawler"), null);
  });

  it("serves reputation scanners the same origin response as a normal browser", async () => {
    const originHtml = "<!doctype html><title>SPA</title><div id='root'></div>";
    const browserUa =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
    const scanners = [
      "Scamadviser.com/1.0",
      "Mozilla/5.0 (compatible; scam-adviser)",
      "Mozilla/5.0 (compatible; urlscan.io)",
      "Mozilla/5.0 (compatible; VirusTotal/1.0)",
      "Sucuri/1.0",
      "Mozilla/5.0 (compatible; SiteAdvisor)",
      "Mozilla/5.0 (compatible; Gridinsoft)",
      "Mozilla/5.0 (compatible; MyWOT/1.0)",
    ];
    const fetchImpl = async () =>
      new Response(originHtml, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      });

    const browser = await handleRequest(
      new Request("https://flashmovies.xyz/", {
        headers: { "user-agent": browserUa },
      }),
      env,
      {},
      { fetch: fetchImpl, cache: memoryCache() },
    );
    const browserBody = await browser.text();

    for (const ua of scanners) {
      const response = await handleRequest(
        new Request("https://flashmovies.xyz/", {
          headers: { "user-agent": ua },
        }),
        env,
        {},
        { fetch: fetchImpl, cache: memoryCache() },
      );
      assert.equal(response.status, 200, ua);
      assert.equal(response.status, browser.status, ua);
      assert.equal(await response.text(), browserBody, ua);
      assert.equal(response.headers.get("content-type"), browser.headers.get("content-type"), ua);
      assert.equal(response.headers.get("x-flash-crawler"), browser.headers.get("x-flash-crawler"), ua);
      assert.equal(response.headers.get("x-robots-tag"), null, ua);
      assert.equal(response.headers.get("x-flash-crawler"), null, ua);
    }
  });

  it("returns 403 for remaining blocked agents", async () => {
    const fetchImpl = async () => {
      throw new Error("blocked bots must not reach origin or TMDB");
    };

    const response = await handleRequest(
      new Request("https://flashmovies.xyz/movie-info?type=movie&id=550", {
        headers: { "user-agent": "Quttera-Scanner/1.0" },
      }),
      env,
      {},
      { fetch: fetchImpl, cache: memoryCache() },
    );

    assert.equal(response.status, 403);
    assert.equal(await response.text(), "Forbidden");
    assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.equal(response.headers.get("x-flash-crawler"), null);
  });

  it("sets X-Prerender on origin passthrough (loop protection)", async () => {
    let seen = null;
    const fetchImpl = async (input) => {
      seen = input;
      return new Response("spa", { headers: { "content-type": "text/html" } });
    };
    await handleRequest(
      new Request("https://flashmovies.xyz/", {
        headers: { "user-agent": "Mozilla/5.0 Chrome/120.0.0.0" },
      }),
      env,
      {},
      { fetch: fetchImpl, cache: memoryCache() },
    );
    assert.equal(seen.headers.get("X-Prerender"), "1");
    assert.doesNotMatch(seen.url, /service\.prerender\.io/);
  });

  it("does not 404 Googlebot on /full-movie (live worker bug)", async () => {
    const fetchImpl = async (input, init = {}) => {
      const url = typeof input === "string" ? input : input.url;
      assert.doesNotMatch(url, /service\.prerender\.io/);
      if (url.includes("api.themoviedb.org/3/movie/550")) {
        return new Response(JSON.stringify(fightClub), {
          headers: { "content-type": "application/json" },
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    };

    const response = await handleRequest(
      new Request("https://flashmovies.xyz/full-movie?type=movie&id=550", {
        headers: {
          "user-agent":
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        },
      }),
      env,
      {},
      { fetch: fetchImpl, cache: memoryCache() },
    );

    const html = await response.text();
    assert.equal(response.status, 200);
    assert.notEqual(html, "Not Found");
    assert.match(html, /<title>Watch Fight Club \(1999\) Free Online — Flash Movies<\/title>/);
    assert.match(html, /rel="canonical" href="https:\/\/flashmovies\.xyz\/movie-info\?type=movie&amp;id=550"/);
    assert.equal(response.headers.get("x-robots-tag"), "noindex");
    assert.match(html, /<meta name="robots" content="noindex, follow">/);
  });

  it("sends X-Robots-Tag noindex and robots meta for /full-movie, not for /movie-info or /", async () => {
    const googlebot =
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
    const browser =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
    const originHtml = "<!doctype html><title>SPA</title><div id='root'></div>";

    const tmdbFetch = async (input, init = {}) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.includes("api.themoviedb.org/3/movie/550")) {
        return new Response(JSON.stringify(fightClub), {
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("api.themoviedb.org")) {
        return tmdbListResult();
      }
      if (String(url).includes("flashmovies.xyz")) {
        return new Response(originHtml, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    };

    const watchPaths = [
      { path: "/full-movie?type=movie&id=550", crawlerMeta: "noindex, follow" },
      { path: "/FULL-MOVIE?type=movie&id=550", crawlerMeta: "noindex, nofollow" },
    ];

    for (const { path, crawlerMeta } of watchPaths) {
      const bot = await handleRequest(
        new Request(`https://flashmovies.xyz${path}`, {
          headers: { "user-agent": googlebot },
        }),
        env,
        {},
        { fetch: tmdbFetch, cache: memoryCache() },
      );
      const botHtml = await bot.text();
      assert.equal(bot.headers.get("x-robots-tag"), "noindex", path);
      assert.match(botHtml, new RegExp(`<meta name="robots" content="${crawlerMeta}">`), path);

      const human = await handleRequest(
        new Request(`https://flashmovies.xyz${path}`, {
          headers: { "user-agent": browser },
        }),
        env,
        {},
        { fetch: tmdbFetch, cache: memoryCache() },
      );
      assert.equal(human.status, 200, path);
      assert.equal(human.headers.get("x-robots-tag"), "noindex", path);
      assert.equal(await human.text(), originHtml, path);
      assert.equal(human.headers.get("x-flash-crawler"), null, path);
    }

    const head = await handleRequest(
      new Request("https://flashmovies.xyz/full-movie?type=movie&id=550", {
        method: "HEAD",
        headers: { "user-agent": browser },
      }),
      env,
      {},
      {
        fetch: async () =>
          new Response(originHtml, {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
        cache: memoryCache(),
      },
    );
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("x-robots-tag"), "noindex");
    assert.equal(head.headers.get("x-flash-crawler"), null);

    const indexed = [
      "/movie-info?type=movie&id=550",
      "/",
    ];
    for (const path of indexed) {
      const bot = await handleRequest(
        new Request(`https://flashmovies.xyz${path}`, {
          headers: { "user-agent": googlebot },
        }),
        env,
        {},
        { fetch: mockTmdbFetch(), cache: memoryCache() },
      );
      const botHtml = await bot.text();
      assert.equal(bot.headers.get("x-flash-crawler"), "1", path);
      assert.doesNotMatch(bot.headers.get("x-robots-tag") || "", /noindex/i, path);
      assert.doesNotMatch(botHtml, /noindex/i, path);
      assert.match(botHtml, /<meta name="robots" content="index, follow">/, path);

      const human = await handleRequest(
        new Request(`https://flashmovies.xyz${path}`, {
          headers: { "user-agent": browser },
        }),
        env,
        {},
        { fetch: tmdbFetch, cache: memoryCache() },
      );
      assert.equal(await human.text(), originHtml, path);
      assert.doesNotMatch(human.headers.get("x-robots-tag") || "", /noindex/i, path);
    }

    const watchPage = readFileSync(
      join(__dirname, "../../../apps/web/src/pages/full-movie/WatchMoviePage.tsx"),
      "utf8",
    );
    const app = readFileSync(join(__dirname, "../../../apps/web/src/App.tsx"), "utf8");
    assert.doesNotMatch(watchPage, /Helmet/);
    assert.equal((watchPage.match(/robots="noindex, follow"/g) || []).length, 4);
    assert.match(app, /path="\/full-movie"/);
    assert.doesNotMatch(app, /movie-watch|tv-watch/);
  });

  it("returns the IndexNow key file from origin for every user agent", async () => {
    const publicDir = join(__dirname, "../../../apps/web/public");
    const filename = readdirSync(publicDir).find((name) => isIndexNowKeyPath(`/${name}`));
    assert.ok(filename);
    const key = readFileSync(join(publicDir, filename), "utf8");
    const agents = [
      "Mozilla/5.0 Chrome/120.0.0.0",
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
      "Mozilla/5.0 (compatible; Scamadviser/1.0)",
      "",
    ];

    for (const userAgent of agents) {
      let seenUrl = "";
      const response = await handleRequest(
        new Request(`https://flashmovies.xyz/${filename}`, {
          headers: userAgent ? { "user-agent": userAgent } : {},
        }),
        env,
        {},
        {
          fetch: async (input) => {
            const request = typeof input === "string" ? null : input;
            seenUrl = typeof input === "string" ? input : input.url;
            assert.equal(request?.headers.get("X-Prerender"), "1");
            return new Response(key, {
              status: 200,
              headers: { "content-type": "text/plain; charset=utf-8" },
            });
          },
          cache: memoryCache(),
        },
      );
      assert.equal(response.status, 200);
      assert.equal(await response.text(), key);
      assert.equal(response.headers.get("content-type"), "text/plain; charset=utf-8");
      assert.equal(response.headers.get("x-flash-crawler"), null);
      assert.equal(seenUrl, `https://flashmovies.xyz/${filename}`);
    }

    const head = await handleRequest(
      new Request(`https://flashmovies.xyz/${filename}`, {
        method: "HEAD",
        headers: {
          "user-agent":
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        },
      }),
      env,
      {},
      {
        fetch: async () =>
          new Response(null, {
            status: 200,
            headers: { "content-type": "text/plain; charset=utf-8" },
          }),
        cache: memoryCache(),
      },
    );
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-type"), "text/plain; charset=utf-8");
    assert.equal(await head.text(), "");
  });

  it("passes X-Prerender + Googlebot through to origin instead of prerender.io", async () => {
    let originHits = 0;
    const fetchImpl = async (input) => {
      originHits += 1;
      const url = typeof input === "string" ? input : input.url;
      assert.doesNotMatch(url, /service\.prerender\.io/);
      return new Response("spa-origin", { headers: { "content-type": "text/html" } });
    };

    const response = await handleRequest(
      new Request("https://flashmovies.xyz/full-movie?type=movie&id=550", {
        headers: {
          "user-agent":
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
          "X-Prerender": "1",
        },
      }),
      env,
      {},
      { fetch: fetchImpl, cache: memoryCache() },
    );

    assert.equal(originHits, 1);
    assert.equal(await response.text(), "spa-origin");
    assert.equal(response.headers.get("x-flash-crawler"), null);
  });

  it("returns 404 crawler HTML for the SPA-hidden movie id", async () => {
    const response = await handleRequest(
      new Request("https://flashmovies.xyz/movie-info?type=movie&id=1439112", {
        headers: {
          "user-agent":
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        },
      }),
      env,
      {},
      {
        fetch: async () => {
          throw new Error("blocked titles must not hit TMDB");
        },
        cache: memoryCache(),
      },
    );
    const html = await response.text();
    assert.equal(response.status, 404);
    assert.match(html, /noindex/);
    assert.match(html, /Page not found/);
    assert.doesNotMatch(html, /application\/ld\+json.*"@type":"Movie"/);
  });

  it("caches failed list TMDB fetches for two minutes, not six hours", async () => {
    const response = await handleRequest(
      new Request(
        "https://flashmovies.xyz/list-items?type=movie&search=popular&title=popular-movies",
        {
          headers: {
            "user-agent":
              "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
          },
        },
      ),
      env,
      {},
      {
        fetch: async () => new Response("nope", { status: 503 }),
        cache: memoryCache(),
      },
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "public, max-age=120");
  });

  it("HEAD cache hits do not include a body", async () => {
    const cache = memoryCache();
    const headers = {
      "user-agent":
        "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    };
    const get = await handleRequest(
      new Request("https://flashmovies.xyz/", { headers }),
      env,
      {},
      { fetch: mockTmdbFetch({ onUnexpected: () => { throw new Error("no origin"); } }), cache },
    );
    assert.ok((await get.text()).length > 0);

    const head = await handleRequest(
      new Request("https://flashmovies.xyz/", { method: "HEAD", headers }),
      env,
      {},
      { fetch: async () => { throw new Error("cache hit must not refetch"); }, cache },
    );
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("x-crawler-cache"), "HIT");
    assert.equal(await head.text(), "");
  });

  it("returns TMDB-backed crawler HTML for Googlebot on a movie URL", async () => {
    const fetchImpl = async (input, init = {}) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.includes("api.themoviedb.org/3/movie/550")) {
        assert.match(init.headers.authorization, /^Bearer test-token$/);
        return new Response(JSON.stringify(fightClub), {
          headers: { "content-type": "application/json" },
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    };

    const response = await handleRequest(
      new Request("https://flashmovies.xyz/movie-info?type=movie&id=550", {
        headers: {
          "user-agent":
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        },
      }),
      env,
      {},
      { fetch: fetchImpl, cache: memoryCache() },
    );

    const html = await response.text();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-flash-crawler"), "1");
    assert.match(html, /<title>Fight Club \(1999\) — Watch Free Online \| Flash Movies<\/title>/);
    assert.match(html, /property="og:title" content="Fight Club \(1999\) — Watch Free Online \| Flash Movies"/);
    assert.match(html, /application\/ld\+json/);
    assert.doesNotMatch(html, /Affiliate Site Verification/);
  });

  it("serves homepage TMDB sections and menu links to crawlers", async () => {
    const cache = memoryCache();
    const request = new Request("https://flashmovies.xyz/", {
      headers: { "user-agent": "Twitterbot/1.0" },
    });

    const first = await handleRequest(request, env, {}, {
      fetch: mockTmdbFetch({ onUnexpected: () => { throw new Error("homepage must not hit origin"); } }),
      cache,
    });
    const html = await first.text();
    assert.match(html, /Watch Free Movies/i);
    assert.match(html, /free movie and TV streaming website/i);
    assert.match(html, /Trending movies this week/);
    assert.match(html, /Fight Club/);
    assert.match(html, /Browse movies by genre/);
    assert.match(html, /aria-label="Site menu"/);
    assert.match(html, /Popular titles/);
    assert.match(html, /Clayface/);
    assert.match(html, /Resident Evil/);
    assert.match(html, /Hope/);
    assert.match(html, /Verity/);
    assert.match(html, /Wildwood/);
    assert.match(html, /Heart of the Beast/);
    assert.match(html, /The Dog Stars/);
    assert.match(html, /movie-info\?type=movie&amp;id=1400940/);
    assert.match(html, /movie-info\?type=movie&amp;id=1423191/);
    assert.match(html, /movie-info\?type=movie&amp;id=1058424/);
    assert.match(html, /movie-info\?type=movie&amp;id=1283515/);
    assert.match(html, /movie-info\?type=movie&amp;id=791523/);
    assert.match(html, /movie-info\?type=movie&amp;id=1263337/);
    assert.match(html, /movie-info\?type=movie&amp;id=1384216/);
    assert.doesNotMatch(html, /Affiliate Site Verification/);
    assert.equal(first.headers.get("x-crawler-cache"), "MISS");

    const second = await handleRequest(request, env, {}, {
      fetch: async () => { throw new Error("cache hit must not refetch"); },
      cache,
    });
    assert.equal(second.headers.get("x-crawler-cache"), "HIT");
    const cachedHtml = await second.text();
    assert.match(cachedHtml, /Fight Club/);
    assert.match(cachedHtml, /Trending TV this week/);
  });

  it("serves genre-filtered discover lists to crawlers", async () => {
    let tmdbUrl = "";
    const fetchImpl = async (input) => {
      const url = typeof input === "string" ? input : input.url;
      tmdbUrl = url;
      return tmdbListResult([{ id: 603, title: "The Matrix", poster_path: "/m.jpg" }]);
    };

    const response = await handleRequest(
      new Request(
        "https://flashmovies.xyz/list-items?type=movie&search=discover&with_genres=28&title=action-movies",
        {
          headers: {
            "user-agent":
              "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
          },
        },
      ),
      env,
      {},
      { fetch: fetchImpl, cache: memoryCache() },
    );
    const html = await response.text();
    assert.match(tmdbUrl, /with_genres=28/);
    assert.match(html, /The Matrix/);
    assert.match(html, /Action Movies/i);
  });

  it("accepts VITE_API_KEY values with or without a Bearer prefix", () => {
    assert.equal(tmdbAuthorization("Bearer abc"), "Bearer abc");
    assert.equal(tmdbAuthorization("abc"), "Bearer abc");
  });

  it("appends recommendations and similar only on movie and TV info detail fetches", async () => {
    const urls = [];
    const fetchImpl = async (input) => {
      urls.push(typeof input === "string" ? input : input.url);
      return new Response(JSON.stringify({ id: 1, title: "X" }), { status: 200 });
    };

    await fetchTmdbDetails("movie", "550", "token", fetchImpl, { includeSimilar: true });
    await fetchTmdbDetails("tv", "1396", "token", fetchImpl, { includeSimilar: true });
    await fetchTmdbDetails("movie", "550", "token", fetchImpl);
    await fetchTmdbDetails("person", "287", "token", fetchImpl, { includeSimilar: true });

    assert.equal(urls.length, 4);
    assert.match(
      urls[0],
      /\/movie\/550\?append_to_response=credits,recommendations,similar&language=en-US$/,
    );
    assert.match(
      urls[1],
      /\/tv\/1396\?append_to_response=credits,recommendations,similar&language=en-US$/,
    );
    assert.match(urls[2], /\/movie\/550\?append_to_response=credits&language=en-US$/);
    assert.match(urls[3], /\/person\/287\?language=en-US$/);
    assert.equal(urls.some((url) => /\/similar\?|\/recommendations\?/.test(url)), false);
  });

  it("renders Similar titles from one TMDB subrequest on movie and TV info pages", async () => {
    const movieCalls = [];
    const moviePayload = {
      ...fightClub,
      recommendations: {
        results: Array.from({ length: 8 }, (_, index) => ({
          id: 5000 + index,
          title: `Movie rec ${index}`,
        })),
      },
      similar: {
        results: Array.from({ length: 4 }, (_, index) => ({
          id: 6000 + index,
          title: `Movie sim ${index}`,
        })),
      },
    };
    const movieResponse = await handleRequest(
      new Request("https://flashmovies.xyz/movie-info?type=movie&id=550", {
        headers: {
          "user-agent":
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        },
      }),
      env,
      {},
      {
        fetch: async (input) => {
          const url = typeof input === "string" ? input : input.url;
          movieCalls.push(url);
          assert.match(url, /append_to_response=credits,recommendations,similar/);
          return new Response(JSON.stringify(moviePayload), {
            headers: { "content-type": "application/json" },
          });
        },
        cache: memoryCache(),
      },
    );
    const movieHtml = await movieResponse.text();
    assert.equal(movieCalls.length, 1);
    assert.match(movieHtml, /<title>Fight Club \(1999\) — Watch Free Online \| Flash Movies<\/title>/);
    assert.match(movieHtml, /<h2>Similar titles<\/h2>/);
    assert.match(movieHtml, /movie-info\?type=movie&amp;id=5000/);
    assert.match(movieHtml, /movie-info\?type=movie&amp;id=6003/);
    assert.equal((movieHtml.match(/Movie rec|Movie sim/g) || []).length, 12);

    const tvCalls = [];
    const tvResponse = await handleRequest(
      new Request("https://flashmovies.xyz/movie-info?type=tv&id=1396", {
        headers: {
          "user-agent":
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        },
      }),
      env,
      {},
      {
        fetch: async (input) => {
          const url = typeof input === "string" ? input : input.url;
          tvCalls.push(url);
          assert.match(url, /\/tv\/1396\?append_to_response=credits,recommendations,similar/);
          return new Response(
            JSON.stringify({
              name: "Breaking Bad",
              first_air_date: "2008-01-20",
              overview: "A chemistry teacher cooks.",
              recommendations: {
                results: Array.from({ length: 8 }, (_, index) => ({
                  id: 7000 + index,
                  name: `TV rec ${index}`,
                })),
              },
              similar: { results: [{ id: 1396, name: "Breaking Bad" }, { id: 8000, name: "Better Call Saul" }] },
            }),
            { headers: { "content-type": "application/json" } },
          );
        },
        cache: memoryCache(),
      },
    );
    const tvHtml = await tvResponse.text();
    assert.equal(tvCalls.length, 1);
    assert.match(tvHtml, /<title>Breaking Bad \(2008\) — Watch Free Online \| Flash Movies<\/title>/);
    assert.match(tvHtml, /movie-info\?type=tv&amp;id=7000/);
    assert.match(tvHtml, /movie-info\?type=tv&amp;id=8000/);
    assert.equal((tvHtml.match(/href="\/movie-info\?type=tv&amp;id=/g) || []).length, 9);
  });

  it("keeps /full-movie on the credits-only detail fetch and omits Similar titles", async () => {
    const calls = [];
    const response = await handleRequest(
      new Request("https://flashmovies.xyz/full-movie?type=movie&id=550", {
        headers: {
          "user-agent":
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        },
      }),
      env,
      {},
      {
        fetch: async (input) => {
          const url = typeof input === "string" ? input : input.url;
          calls.push(url);
          return new Response(
            JSON.stringify({
              ...fightClub,
              recommendations: { results: [{ id: 807, title: "Se7en" }] },
            }),
            { headers: { "content-type": "application/json" } },
          );
        },
        cache: memoryCache(),
      },
    );
    const html = await response.text();
    assert.deepEqual(calls, [
      "https://api.themoviedb.org/3/movie/550?append_to_response=credits&language=en-US",
    ]);
    assert.match(html, /<title>Watch Fight Club \(1999\) Free Online — Flash Movies<\/title>/);
    assert.doesNotMatch(html, /Similar titles/);
    assert.doesNotMatch(html, /Se7en/);
  });

  it("bumps CACHE_KEY_VERSION so similar-title HTML replaces cached crawler pages", () => {
    const toml = readFileSync(join(__dirname, "../wrangler.toml"), "utf8");
    assert.match(toml, /CACHE_KEY_VERSION = "12"/);
  });
});
