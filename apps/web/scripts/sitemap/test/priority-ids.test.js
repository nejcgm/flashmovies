import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  loadPriorityCatalogIds,
  mergePriorityCatalogs,
  parsePopularTitles,
  parsePriorityUrls,
} from "../lib/priority-ids.js";
import { applyPriorityCatalog, BLOCKED_MOVIE_ID } from "../lib/tmdb-ids.js";

describe("sitemap priority ids", () => {
  it("parses movie-info ids from priority-urls text and skips hubs", () => {
    const parsed = parsePriorityUrls(`
https://flashmovies.xyz/
https://flashmovies.xyz/list-items?type=movie&search=popular&title=most-popular-movies
https://flashmovies.xyz/movie-info?type=movie&id=278
https://flashmovies.xyz/movie-info?type=movie&id=238
https://flashmovies.xyz/movie-info?type=tv&id=289517
# comment
not a url
`);
    assert.deepEqual(parsed.movieIds, [278, 238]);
    assert.deepEqual(parsed.tvIds, [289517]);
    assert.deepEqual(parsed.personIds, []);
  });

  it("parses popular-titles.json entries", () => {
    const parsed = parsePopularTitles([
      { id: 791523, type: "movie", title: "Wildwood" },
      { id: "1396", type: "tv" },
      { id: 31, type: "person" },
      { id: 0, type: "movie" },
    ]);
    assert.deepEqual(parsed, { movieIds: [791523], tvIds: [1396], personIds: [31] });
  });

  it("loads ids from repo files when present", () => {
    const root = mkdtempSync(path.join(tmpdir(), "priority-ids-"));
    mkdirSync(path.join(root, "docs/seo"), { recursive: true });
    mkdirSync(path.join(root, "workers/prerender-worker/src"), { recursive: true });
    writeFileSync(
      path.join(root, "docs/seo/priority-urls.txt"),
      "https://flashmovies.xyz/movie-info?type=movie&id=278\n",
    );
    writeFileSync(
      path.join(root, "workers/prerender-worker/src/popular-titles.json"),
      JSON.stringify([{ id: 791523, type: "movie", title: "Wildwood" }]),
    );
    try {
      const loaded = loadPriorityCatalogIds({ repoRoot: root });
      assert.deepEqual(loaded.movieIds, [278, 791523]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("places priority ids first and caps the catalog", () => {
    const catalog = applyPriorityCatalog(
      {
        source: "test",
        movieIds: [1, 2, 3, 4, 5],
        tvIds: [11, 12, 13],
        personIds: [21, 22, 23],
      },
      {
        priority: { movieIds: [278, 1], tvIds: [289517], personIds: [31] },
        maxMovies: 3,
        maxTv: 2,
        maxPeople: 2,
      },
    );
    assert.deepEqual(catalog.movieIds, [278, 1, 2]);
    assert.deepEqual(catalog.tvIds, [289517, 11]);
    assert.deepEqual(catalog.personIds, [31, 21]);
    assert.equal(catalog.source, "test");
    assert.equal(catalog.movieIds.includes(BLOCKED_MOVIE_ID), false);
  });

  it("merges catalogs without duplicating ids", () => {
    const merged = mergePriorityCatalogs(
      { movieIds: [278, 238], tvIds: [1], personIds: [] },
      { movieIds: [238, 550], tvIds: [1, 2], personIds: [31] },
    );
    assert.deepEqual(merged.movieIds, [278, 238, 550]);
    assert.deepEqual(merged.tvIds, [1, 2]);
    assert.deepEqual(merged.personIds, [31]);
  });
});
