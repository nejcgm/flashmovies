import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LIST_FETCH_PAGES, fetchTmdbList } from "../src/tmdb.js";

describe("TMDB list fetch", () => {
  it("requests two list pages and merges unique results", async () => {
    assert.equal(LIST_FETCH_PAGES, 2);
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(url);
      const page = Number(new URL(url).searchParams.get("page"));
      const start = (page - 1) * 20;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          page,
          results: Array.from({ length: 20 }, (_, index) => ({
            id: start + index + 1,
            title: `Movie ${start + index + 1}`,
          })),
        }),
      };
    };

    const payload = await fetchTmdbList("movie", "popular", "test-key", fetchImpl);
    assert.equal(payload.status, 200);
    assert.equal(payload.data.results.length, 40);
    assert.equal(payload.data.results[0].id, 1);
    assert.equal(payload.data.results[39].id, 40);
    assert.equal(calls.length, 2);
    assert.match(calls[0], /[?&]page=1/);
    assert.match(calls[1], /[?&]page=2/);
  });

  it("stops after a short first page", async () => {
    let pages = 0;
    const fetchImpl = async () => {
      pages += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({ page: 1, results: [{ id: 550, title: "Fight Club" }] }),
      };
    };
    const payload = await fetchTmdbList("movie", "popular", "test-key", fetchImpl);
    assert.equal(pages, 1);
    assert.equal(payload.data.results.length, 1);
  });
});
