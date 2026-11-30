import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { listPage, LIST_LINKS_MAX, renderHtml } from "../src/html.js";
import {
  MOVIE_GENRE_HUBS,
  TV_GENRE_HUBS,
  listPageHubSections,
  yearHubLinks,
} from "../src/hub-links.js";

function discoverRoute(overrides = {}) {
  return {
    kind: "list",
    pathname: "/list-items",
    type: "movie",
    listSearch: "discover",
    listTitle: "browse-movies-by-genre",
    listFilters: {
      withGenres: null,
      primaryReleaseYear: null,
      firstAirDateYear: null,
      voteAverageGte: null,
      voteAverageLte: null,
    },
    ...overrides,
  };
}

describe("crawler list hub links", () => {
  it("caps list title links at 40", () => {
    assert.equal(LIST_LINKS_MAX, 40);
    const results = Array.from({ length: 50 }, (_, index) => ({
      id: 1000 + index,
      title: `Title ${index}`,
    }));
    const page = listPage({
      route: {
        kind: "list",
        pathname: "/list-items",
        type: "movie",
        listSearch: "trending_week",
        listTitle: "trending-movies-this-week",
        listFilters: {},
      },
      data: { results },
      canonical:
        "https://flashmovies.xyz/list-items?type=movie&search=trending_week&title=trending-movies-this-week",
      siteOrigin: "https://flashmovies.xyz",
    });
    assert.equal(page.links.length, 40);
    assert.equal(page.links[0].href, "/movie-info?type=movie&id=1000");
    assert.equal(page.links[39].href, "/movie-info?type=movie&id=1039");
    assert.equal(page.navSections.length, 0);
  });

  it("adds genre, year and rating hubs on browse-by-genre pages", () => {
    const now = new Date("2026-11-30T08:00:00+01:00");
    const sections = listPageHubSections(discoverRoute(), now);
    assert.deepEqual(sections.map((section) => section.title), ["Genres", "Years", "Ratings"]);
    assert.equal(sections[0].links.length, MOVIE_GENRE_HUBS.length);
    assert.ok(sections[0].links.some((link) => link.href.includes("with_genres=28&title=action-movies")));
    assert.equal(sections[0].links.find((link) => link.href.includes("with_genres=28")).text, "Action Movies");
    assert.equal(sections[1].links.length, yearHubLinks("movie", now).length);
    assert.ok(sections[1].links[0].href.includes("primary_release_year=2026"));
    assert.ok(sections[2].links.some((link) => link.href.includes("vote_average.gte=8")));
  });

  it("adds sibling genre links on a specific genre hub", () => {
    const sections = listPageHubSections(
      discoverRoute({
        listTitle: "action-movies",
        listFilters: {
          withGenres: "28",
          primaryReleaseYear: null,
          firstAirDateYear: null,
          voteAverageGte: null,
          voteAverageLte: null,
        },
      }),
    );
    assert.deepEqual(sections.map((section) => section.title), ["Genres"]);
    assert.equal(sections[0].links.length, MOVIE_GENRE_HUBS.length);
  });

  it("adds tv genre hubs on the tv browse page", () => {
    const sections = listPageHubSections(
      discoverRoute({
        type: "tv",
        listTitle: "browse-shows-by-genre",
      }),
    );
    assert.equal(sections[0].links.length, TV_GENRE_HUBS.length);
    assert.ok(sections[0].links.some((link) => link.href.includes("type=tv") && link.href.includes("with_genres=35")));
  });

  it("renders browse-page hub links in the crawler HTML", () => {
    const page = listPage({
      route: discoverRoute(),
      data: { results: [{ id: 550, title: "Fight Club" }] },
      canonical: "https://flashmovies.xyz/list-items?type=movie&search=discover&title=browse-movies-by-genre",
      siteOrigin: "https://flashmovies.xyz",
    });
    const html = renderHtml(page, "https://flashmovies.xyz");
    assert.match(html, /<h2>Genres<\/h2>/);
    assert.match(html, /with_genres=28&amp;title=action-movies/);
    assert.match(html, /primary_release_year=2026&amp;title=2026-movies/);
    assert.match(html, /title=highly-rated-movies/);
  });
});
