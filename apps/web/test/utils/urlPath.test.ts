import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  nextBrowserUrl,
  normalizeInitialBrowserPath,
  stripTrailingSlashPath,
} from "../../src/utils/urlPath.ts";

describe("stripTrailingSlashPath", () => {
  it("leaves root alone and strips other trailing slashes", () => {
    assert.equal(stripTrailingSlashPath("/"), "/");
    assert.equal(stripTrailingSlashPath(""), "/");
    assert.equal(stripTrailingSlashPath("/movie-info"), "/movie-info");
    assert.equal(stripTrailingSlashPath("/movie-info/"), "/movie-info");
    assert.equal(stripTrailingSlashPath("/full-movie///"), "/full-movie");
    assert.equal(stripTrailingSlashPath("///"), "/");
  });
});

describe("normalizeInitialBrowserPath", () => {
  it("replaceState's the slash-free path and keeps the query and hash", () => {
    assert.equal(
      nextBrowserUrl({ pathname: "/full-movie/", search: "?type=movie&id=550", hash: "#t=1" }),
      "/full-movie?type=movie&id=550#t=1",
    );
    assert.equal(nextBrowserUrl({ pathname: "/", search: "", hash: "" }), null);
    assert.equal(nextBrowserUrl({ pathname: "/watchlist", search: "", hash: "" }), null);

    const calls: unknown[][] = [];
    const history = {
      state: { idx: 1 },
      replaceState(...args: unknown[]) {
        calls.push(args);
      },
    };
    assert.equal(
      normalizeInitialBrowserPath(
        { pathname: "/movie-info/", search: "?type=tv&id=1396", hash: "" },
        history,
      ),
      true,
    );
    assert.deepEqual(calls, [[{ idx: 1 }, "", "/movie-info?type=tv&id=1396"]]);
    assert.equal(
      normalizeInitialBrowserPath({ pathname: "/movie-info", search: "", hash: "" }, history),
      false,
    );
    assert.equal(calls.length, 1);
  });
});
