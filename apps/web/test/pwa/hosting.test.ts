import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { shouldBypass } from "../../../../workers/prerender-worker/src/routes.js";

const webRoot = new URL("../../", import.meta.url);

function read(relative: string): string {
  return readFileSync(new URL(relative, webRoot), "utf8");
}

function pngSize(bytes: Buffer): { width: number; height: number } {
  assert.equal(bytes.subarray(1, 4).toString("latin1"), "PNG");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe("pwa hosting files", () => {
  const firebase = JSON.parse(read("firebase.json"));
  const hosting = firebase.hosting;
  const manifest = JSON.parse(read("public/manifest.webmanifest"));
  const indexHtml = read("index.html");

  it("links a standalone manifest that uses the existing black theme", () => {
    assert.match(indexHtml, /<link rel="manifest" href="\/manifest\.webmanifest"\s*\/?>/);
    assert.match(indexHtml, /<meta name="theme-color" content="#000000"\s*\/?>/);
    assert.equal(manifest.name, "Flash Movies");
    assert.equal(manifest.short_name, "Flash Movies");
    assert.equal(manifest.start_url, "/");
    assert.equal(manifest.scope, "/");
    assert.equal(manifest.display, "standalone");
    assert.equal(manifest.theme_color, "#000000");
    assert.equal(manifest.background_color, "#000000");

    const icons = manifest.icons as Array<{ src: string; sizes: string; type: string; purpose: string }>;
    const byPurpose = (purpose: string, size: string) =>
      icons.find((icon) => icon.purpose === purpose && icon.sizes === size);
    assert.equal(byPurpose("any", "192x192")?.src, "/icons/icon-192.png");
    assert.equal(byPurpose("any", "512x512")?.src, "/icons/icon-512.png");
    assert.equal(byPurpose("maskable", "192x192")?.src, "/icons/icon-192-maskable.png");
    assert.equal(byPurpose("maskable", "512x512")?.src, "/icons/icon-512-maskable.png");
    for (const icon of icons) assert.equal(icon.type, "image/png");

    assert.deepEqual(pngSize(readFileSync(new URL("public/icons/icon-192.png", webRoot))), { width: 192, height: 192 });
    assert.deepEqual(pngSize(readFileSync(new URL("public/icons/icon-512.png", webRoot))), { width: 512, height: 512 });
    assert.deepEqual(pngSize(readFileSync(new URL("public/icons/icon-192-maskable.png", webRoot))), {
      width: 192,
      height: 192,
    });
    assert.deepEqual(pngSize(readFileSync(new URL("public/icons/icon-512-maskable.png", webRoot))), {
      width: 512,
      height: 512,
    });
  });

  it("serves sw.js and the manifest with no-cache and does not rewrite them to the shell", () => {
    const headers = hosting.headers || [];
    const rule = (source: string) => headers.find((entry: { source?: string }) => entry.source === source);
    const value = (source: string, key: string) =>
      (rule(source)?.headers || []).find((header: { key: string }) => header.key === key)?.value;

    assert.equal(value("/sw.js", "Cache-Control"), "no-cache");
    assert.match(value("/sw.js", "Content-Type"), /application\/javascript/);
    assert.equal(value("/manifest.webmanifest", "Cache-Control"), "no-cache");
    assert.equal(value("/manifest.webmanifest", "Content-Type"), "application/manifest+json; charset=utf-8");
    assert.ok(headers.findIndex((entry: { source?: string }) => entry.source === "/sw.js") > headers.findIndex((entry: { source?: string }) => entry.source === "**/*.js"));
    assert.ok(
      headers.findIndex((entry: { source?: string }) => entry.source === "/manifest.webmanifest") >
        headers.findIndex((entry: { source?: string }) => entry.source === "**"),
    );

    const rewrites = hosting.rewrites || [];
    assert.equal(
      rewrites.some(
        (entry: { source?: string }) => entry.source === "/sw.js" || entry.source === "/manifest.webmanifest",
      ),
      false,
    );
    assert.equal(rewrites.at(-1)?.destination, "/index.html");
    assert.match(read("vite.config.ts"), /serviceWorker\.ts/);
    assert.match(read("vite.config.ts"), /dist\/sw\.js/);
    assert.match(read("src/pwa/serviceWorker.ts"), /bindServiceWorker/);
  });

  it("lets the prerender worker bypass the manifest, service worker, icons, robots, and sitemaps", () => {
    const origin = "https://flashmovies.xyz";
    for (const path of [
      "/sw.js",
      "/manifest.webmanifest",
      "/icons/icon-192.png",
      "/icons/icon-512-maskable.png",
      "/robots.txt",
      "/sitemap.xml",
      "/sitemaps/static.xml",
    ]) {
      assert.equal(shouldBypass(new URL(path, origin)), true, path);
    }
    assert.equal(shouldBypass(new URL("/", origin)), false);
    assert.equal(shouldBypass(new URL("/movie-info?type=movie&id=550", origin)), false);
    assert.equal(shouldBypass(new URL("/full-movie?type=movie&id=550", origin)), false);
  });
});
