import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canonicalWatchUrl } from "../../../src/pages/full-movie/watchCanonical.ts";

describe("canonicalWatchUrl", () => {
  it("builds origin plus a slash-free path without tracking params", () => {
    assert.equal(
      canonicalWatchUrl(
        "https://flashmovies.xyz",
        "/full-movie/",
        "?type=movie&id=550&utm_source=ig&utm_medium=social&fbclid=abc&gclid=xyz",
      ),
      "https://flashmovies.xyz/movie-info?type=movie&id=550",
    );
    assert.equal(
      canonicalWatchUrl(
        "https://www.flashmovies.xyz/",
        "/FULL-MOVIE///",
        "?id=1396&type=tv&UTM_Campaign=spring&_ga=GA1.2.secret",
      ),
      "https://flashmovies.xyz/movie-info?type=tv&id=1396",
    );
    assert.equal(
      canonicalWatchUrl("https://flashmovies.xyz", "/full-movie", ""),
      "https://flashmovies.xyz/full-movie",
    );
    assert.equal(
      canonicalWatchUrl("https://flashmovies.xyz", "/", "?utm_source=home"),
      "https://flashmovies.xyz/",
    );
  });
});