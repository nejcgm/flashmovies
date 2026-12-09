import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fullMoviePath, movieInfoPath, movieInfoUrl, titleQuery } from "../../src/utils/titleUrl.ts";

describe("title URLs", () => {
  it("uses type then id, matching the sitemap canonical", () => {
    assert.equal(titleQuery("movie", 550), "type=movie&id=550");
    assert.equal(movieInfoPath("tv", "1396"), "/movie-info?type=tv&id=1396");
    assert.equal(fullMoviePath("movie", "969681"), "/full-movie?type=movie&id=969681");
    assert.equal(
      movieInfoUrl("movie", "969681"),
      "https://flashmovies.xyz/movie-info?type=movie&id=969681",
    );
  });
});
