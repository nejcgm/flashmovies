import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canonicalListUrl,
  discoverFilterQuery,
  parseListFilters,
} from "../../src/utils/listQuery.ts";

describe("list query canonicals", () => {
  it("orders params like the prerender worker and drops tracking params", () => {
    assert.equal(
      canonicalListUrl(
        "?title=2024-movies&utm_source=ig&primary_release_year=2024&type=movie&search=discover&fbclid=abc",
      ),
      "https://flashmovies.xyz/list-items?type=movie&search=discover&primary_release_year=2024&title=2024-movies",
    );
    assert.equal(
      canonicalListUrl(
        "type=tv&search=discover&vote_average.lte=8&vote_average.gte=7&title=good-rated-tv-shows",
      ),
      "https://flashmovies.xyz/list-items?type=tv&search=discover&vote_average.gte=7&vote_average.lte=8&title=good-rated-tv-shows",
    );
  });

  it("keeps only valid discover filters for the TMDB request", () => {
    const filters = parseListFilters(
      new URLSearchParams(
        "with_genres=28,12&primary_release_year=2024&first_air_date_year=nope&vote_average.gte=8&vote_average.lte=10",
      ),
    );
    assert.equal(filters.withGenres, "28,12");
    assert.equal(filters.primaryReleaseYear, "2024");
    assert.equal(filters.firstAirDateYear, null);
    assert.equal(
      discoverFilterQuery("movie", filters),
      "with_genres=28,12&primary_release_year=2024&vote_average.gte=8&vote_average.lte=10",
    );
    assert.equal(
      discoverFilterQuery("tv", { ...filters, firstAirDateYear: "2020" }),
      "with_genres=28,12&first_air_date_year=2020&vote_average.gte=8&vote_average.lte=10",
    );
  });
});
