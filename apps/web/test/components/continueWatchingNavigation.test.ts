import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { fullMoviePath } from "../../src/utils/titleUrl.ts";

const SRC_ROOT = fileURLToPath(new URL("../../src", import.meta.url));

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      files.push(...walk(path));
      continue;
    }
    if (/\.(ts|tsx|js|jsx)$/.test(name)) files.push(path);
  }
  return files;
}

describe("continue watching navigation", () => {
  it("opens titles with the canonical type-then-id watch URL", () => {
    const row = readFileSync(
      new URL(
        "../../src/components/continue-watching/ContinueWatchingRow.tsx",
        import.meta.url,
      ),
      "utf8",
    );
    assert.match(row, /from ["']\.\.\/\.\.\/utils\/titleUrl/);
    assert.match(row, /navigate\(fullMoviePath\(item\.type, item\.id\)\)/);
    assert.doesNotMatch(row, /\/full-movie\?id=/);
    assert.equal(
      fullMoviePath("movie", "550"),
      "/full-movie?type=movie&id=550",
    );
    assert.equal(fullMoviePath("tv", "1396"), "/full-movie?type=tv&id=1396");
  });

  it("does not build internal /full-movie or /movie-info links with id before type", () => {
    const reversed = /\/(?:full-movie|movie-info)\?id=/;
    const offenders = walk(SRC_ROOT).filter((path) =>
      reversed.test(readFileSync(path, "utf8")),
    );
    assert.deepEqual(offenders, []);
  });
});
