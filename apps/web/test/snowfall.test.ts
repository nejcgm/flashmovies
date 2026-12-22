import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const webRoot = new URL("../", import.meta.url);

function read(relative: string): string {
  return readFileSync(new URL(relative, webRoot), "utf8");
}

describe("winter snowfall restore", () => {
  it("keeps the previous react-snowfall dependency", () => {
    const pkg = JSON.parse(read("package.json")) as {
      dependencies?: Record<string, string>;
    };
    assert.equal(pkg.dependencies?.["react-snowfall"], "^2.4.0");
  });

  it("mounts Snowfall in main.tsx with the last winter settings", () => {
    const main = read("src/main.tsx");
    assert.match(main, /import \{ Snowfall \} from ['"]react-snowfall['"]/);
    assert.match(
      main,
      /<Snowfall\s+snowflakeCount=\{100\}\s+speed=\{\[0\.9, 1\.7\]\}\s+radius=\{\[0\.85, 1\.25\]\}\s+opacity=\{\[0\.13, 0\.3\]\}\s+wind=\{\[-0\.1, 0\.4\]\}\s+\/>/,
    );
    assert.doesNotMatch(main, /\{\/\*\s*<Snowfall/);
  });
});
