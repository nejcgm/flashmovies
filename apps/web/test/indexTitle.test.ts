import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

describe("SPA shell title", () => {
  it("has exactly one title element", () => {
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    const titles = html.match(/<title\b[^>]*>[\s\S]*?<\/title>/gi) ?? [];
    assert.deepEqual(titles, ["<title>Flash Movies</title>"]);
  });
});
