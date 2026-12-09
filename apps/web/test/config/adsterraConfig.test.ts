import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAdsterraConfig } from "../../src/config/adsterraConfig.ts";

const NEW_SMARTLINK = "https://directyp.org/4/22e656243ca5f0a2aef1c31a7cf4a3a7";
const OLD_SMARTLINK = "https://raptripeessentially.com/s950viwd5w?key=22e656243ca5f0a2aef1c31a7cf4a3a7";

describe("getAdsterraConfig smartlink", () => {
  it("uses the 30 Nov 2026 Adsterra direct link and keeps affiliate URLs", () => {
    const cfg = getAdsterraConfig();
    assert.equal(cfg.url, NEW_SMARTLINK);
    assert.notEqual(cfg.url, OLD_SMARTLINK);
    assert.equal(cfg.url.includes("raptripeessentially.com"), false);
    assert.deepEqual(cfg.affiliateUrl, [
      "https://www.amazon.com/s?k=movie+posters&tag=flashmovies0b-20",
      "https://s.click.aliexpress.com/e/_c458hOb9",
    ]);
    assert.equal(cfg.enabled, true);
  });
});
