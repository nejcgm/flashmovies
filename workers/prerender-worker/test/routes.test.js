import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  apexRedirectUrl,
  canonicalUrl,
  IGNORE_EXTENSIONS,
  movieInfoCanonical,
  isFullMoviePath,
  isIndexNowKeyPath,
  parseRoute,
  shouldBypass,
  trailingSlashMovieRedirect,
  trailingSlashSitemapRedirect,
} from "../src/routes.js";

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "../../../apps/web/public");

describe("routes", () => {
  it("parses movie, TV, and person detail URLs", () => {
    const movie = parseRoute(new URL("https://flashmovies.xyz/movie-info/?id=550&type=movie"));
    assert.deepEqual(movie, {
      kind: "detail",
      pathname: "/movie-info",
      type: "movie",
      id: "550",
    });

    const tv = parseRoute(new URL("https://flashmovies.xyz/full-movie?type=tv&id=1396"));
    assert.equal(tv.kind, "detail");
    assert.equal(tv.type, "tv");
    assert.equal(tv.id, "1396");

    const blocked = parseRoute(
      new URL("https://flashmovies.xyz/movie-info?type=movie&id=1439112"),
    );
    assert.equal(blocked.kind, "not-found");
    const blockedWatch = parseRoute(
      new URL("https://flashmovies.xyz/full-movie?type=movie&id=1439112"),
    );
    assert.equal(blockedWatch.kind, "not-found");

    const person = parseRoute(new URL("https://flashmovies.xyz/movie-info?type=person&id=287"));
    assert.equal(person.kind, "detail");
    assert.equal(person.type, "person");
  });

  it("parses list and static catalog routes", () => {
    const list = parseRoute(
      new URL("https://flashmovies.xyz/list-items?type=movie&search=popular&title=popular-movies"),
    );
    assert.equal(list.kind, "list");
    assert.equal(list.listSearch, "popular");

    assert.equal(parseRoute(new URL("https://flashmovies.xyz/")).kind, "home");
    assert.equal(parseRoute(new URL("https://flashmovies.xyz/frequently-asked-questions")).kind, "faq");
    assert.equal(parseRoute(new URL("https://flashmovies.xyz/unknown-page")).kind, "not-found");

    const genreList = parseRoute(
      new URL(
        "https://flashmovies.xyz/list-items?type=movie&search=discover&with_genres=28&title=action-movies",
      ),
    );
    assert.equal(genreList.kind, "list");
    assert.equal(genreList.listFilters?.withGenres, "28");
  });

  it("bypasses SPA assets and sitemaps", () => {
    assert.equal(shouldBypass(new URL("https://flashmovies.xyz/assets/index-abc.js")), true);
    assert.equal(shouldBypass(new URL("https://flashmovies.xyz/sitemap.xml")), true);
    assert.equal(shouldBypass(new URL("https://flashmovies.xyz/sitemap.xml/")), true);
    assert.equal(shouldBypass(new URL("https://flashmovies.xyz/sitemaps/movie-info.xml")), true);
    assert.equal(shouldBypass(new URL("https://flashmovies.xyz/sitemaps/movie-info.xml/")), true);
    assert.equal(shouldBypass(new URL("https://flashmovies.xyz/robots.txt")), true);
    assert.equal(shouldBypass(new URL("https://flashmovies.xyz/flash-movies-logo.png")), true);
    assert.equal(shouldBypass(new URL("https://flashmovies.xyz/movie-info?type=movie&id=550")), false);
    assert.equal(shouldBypass(new URL("https://flashmovies.xyz/full-movie?type=movie&id=550")), false);
    assert.equal(isFullMoviePath("/full-movie"), true);
    assert.equal(isFullMoviePath("/full-movie/"), true);
    assert.equal(isFullMoviePath("/FULL-MOVIE"), true);
    assert.equal(isFullMoviePath("/Full-Movie///"), true);
    assert.equal(isFullMoviePath("/movie-info"), false);
    assert.equal(isFullMoviePath("/full-movie/extra"), false);
  });

  it("bypasses the IndexNow key file for every crawler path check", () => {
    const filename = readdirSync(publicDir).find((name) => isIndexNowKeyPath(`/${name}`));
    assert.ok(filename, "missing IndexNow key file in apps/web/public");
    assert.equal(shouldBypass(new URL(`https://flashmovies.xyz/${filename}`)), true);
    assert.equal(isIndexNowKeyPath("/robots.txt"), false);
    assert.equal(isIndexNowKeyPath("/short.txt"), false);
    assert.equal(isIndexNowKeyPath(`/${filename}/`), false);
    assert.equal(isIndexNowKeyPath(`/sitemaps/${filename}`), false);
  });

  it("301s trailing-slash sitemap URLs to the real XML file", () => {
    const origin = "https://flashmovies.xyz";
    assert.equal(
      trailingSlashSitemapRedirect(new URL("https://flashmovies.xyz/sitemap.xml/"), origin),
      "https://flashmovies.xyz/sitemap.xml",
    );
    assert.equal(
      trailingSlashSitemapRedirect(
        new URL("https://flashmovies.xyz/sitemaps/static.xml/"),
        origin,
      ),
      "https://flashmovies.xyz/sitemaps/static.xml",
    );
    assert.equal(
      trailingSlashSitemapRedirect(new URL("https://flashmovies.xyz/sitemap.xml"), origin),
      null,
    );
    assert.equal(
      trailingSlashSitemapRedirect(
        new URL("https://flashmovies.xyz/sitemaps/static.xml"),
        origin,
      ),
      null,
    );
    assert.equal(
      trailingSlashSitemapRedirect(
        new URL("https://flashmovies.xyz/movie-info/?type=movie&id=550"),
        origin,
      ),
      null,
    );
  });

  it("301s trailing-slash movie and watch paths and keeps the query string", () => {
    const origin = "https://flashmovies.xyz";
    assert.equal(
      trailingSlashMovieRedirect(
        new URL("https://flashmovies.xyz/movie-info/?type=movie&id=550&utm_source=ig"),
        origin,
      ),
      "https://flashmovies.xyz/movie-info?type=movie&id=550&utm_source=ig",
    );
    assert.equal(
      trailingSlashMovieRedirect(
        new URL("https://flashmovies.xyz/full-movie///?type=tv&id=1396"),
        origin,
      ),
      "https://flashmovies.xyz/full-movie?type=tv&id=1396",
    );
    assert.equal(
      trailingSlashMovieRedirect(
        new URL("https://www.flashmovies.xyz/Movie-Info/?id=550&type=movie"),
        "https://www.flashmovies.xyz",
      ),
      "https://www.flashmovies.xyz/Movie-Info?id=550&type=movie",
    );
    assert.equal(
      trailingSlashMovieRedirect(new URL("https://flashmovies.xyz/movie-info?type=movie&id=550"), origin),
      null,
    );
    assert.equal(
      trailingSlashMovieRedirect(new URL("https://flashmovies.xyz/full-movie"), origin),
      null,
    );
    assert.equal(
      trailingSlashMovieRedirect(new URL("https://flashmovies.xyz/list-items/"), origin),
      null,
    );
    assert.equal(
      trailingSlashMovieRedirect(new URL("https://flashmovies.xyz/movie-info/extra/"), origin),
      null,
    );
  });

  it("reuses the live IGNORE_EXTENSIONS suffixes", () => {
    for (const ext of [".js", ".css", ".png", ".woff2", ".webp", ".xml"]) {
      assert.ok(IGNORE_EXTENSIONS.includes(ext), `missing ${ext}`);
    }
  });

  it("builds a stable canonical without _escaped_fragment_", () => {
    const url = new URL(
      "https://flashmovies.xyz/movie-info/?id=550&type=movie&_escaped_fragment_=",
    );
    assert.equal(
      canonicalUrl(url, "https://flashmovies.xyz"),
      "https://flashmovies.xyz/movie-info?type=movie&id=550",
    );

    const listUrl = new URL(
      "https://flashmovies.xyz/list-items?title=action-movies&search=discover&type=movie&with_genres=28",
    );
    assert.equal(
      canonicalUrl(listUrl, "https://flashmovies.xyz"),
      "https://flashmovies.xyz/list-items?type=movie&search=discover&with_genres=28&title=action-movies",
    );

    const watch = new URL(
      "https://www.flashmovies.xyz/full-movie?id=550&type=movie&utm_source=ig",
    );
    assert.equal(
      canonicalUrl(watch, "https://flashmovies.xyz"),
      "https://flashmovies.xyz/movie-info?type=movie&id=550",
    );
    assert.equal(
      movieInfoCanonical("https://flashmovies.xyz/", "tv", "1396"),
      "https://flashmovies.xyz/movie-info?type=tv&id=1396",
    );
  });

  it("redirects http and www to the https apex and leaves other hosts", () => {
    assert.equal(
      apexRedirectUrl(new URL("https://www.flashmovies.xyz/movie-info?type=movie&id=550")),
      "https://flashmovies.xyz/movie-info?type=movie&id=550",
    );
    assert.equal(
      apexRedirectUrl(new URL("http://flashmovies.xyz/movie-info?id=1396&type=tv")),
      "https://flashmovies.xyz/movie-info?id=1396&type=tv",
    );
    assert.equal(
      apexRedirectUrl(new URL("http://www.flashmovies.xyz/movie-info/?type=movie&id=550")),
      "https://flashmovies.xyz/movie-info/?type=movie&id=550",
    );
    assert.equal(apexRedirectUrl(new URL("https://flashmovies.xyz/")), null);
    assert.equal(apexRedirectUrl(new URL("https://prerender-worker.example.workers.dev/")), null);
  });
});
