import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { assertProductionViteEnv } from "../vite.config.ts";

const REQUIRED = ["VITE_API_KEY", "VITE_API_URL"] as const;

describe("production Vite env", () => {
  let dir = "";
  let previousCwd = "";
  let envSnapshot: NodeJS.ProcessEnv = {};

  beforeEach(async () => {
    previousCwd = process.cwd();
    envSnapshot = { ...process.env };
    for (const key of REQUIRED) delete process.env[key];
    dir = await mkdtemp(path.join(tmpdir(), "vite-production-env-"));
    process.chdir(dir);
  });

  afterEach(async () => {
    process.chdir(previousCwd);
    for (const key of Object.keys(process.env)) {
      if (!(key in envSnapshot)) delete process.env[key];
    }
    for (const [key, value] of Object.entries(envSnapshot)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("throws a clear error when a production build has neither source", () => {
    assert.throws(
      () => assertProductionViteEnv("build", "production"),
      /Production build requires non-empty VITE_API_KEY and VITE_API_URL\. Missing or empty: VITE_API_KEY, VITE_API_URL\./,
    );
  });

  it("names only the missing variable", async () => {
    await writeFile(path.join(dir, ".env"), "VITE_API_KEY=Bearer test-key\n");
    assert.throws(
      () => assertProductionViteEnv("build", "production"),
      /Missing or empty: VITE_API_URL\./,
    );
  });

  it("accepts values loaded from .env", async () => {
    await writeFile(
      path.join(dir, ".env"),
      "VITE_API_KEY=Bearer test-key\nVITE_API_URL=https://api.example.test\n",
    );
    assert.doesNotThrow(() => assertProductionViteEnv("build", "production"));
  });

  it("loads .env.production for a production build and ignores .env.development", async () => {
    await writeFile(
      path.join(dir, ".env.development"),
      "VITE_API_KEY=Bearer dev-key\nVITE_API_URL=http://localhost:3000\n",
    );
    assert.throws(
      () => assertProductionViteEnv("build", "production"),
      /Missing or empty: VITE_API_KEY, VITE_API_URL\./,
    );

    await writeFile(
      path.join(dir, ".env.production"),
      "VITE_API_KEY=Bearer prod-key\nVITE_API_URL=https://api.example.test\n",
    );
    assert.doesNotThrow(() => assertProductionViteEnv("build", "production"));
  });

  it("accepts process env when no env file exists", () => {
    process.env.VITE_API_KEY = "Bearer from-ci";
    process.env.VITE_API_URL = "https://api.example.test";
    assert.doesNotThrow(() => assertProductionViteEnv("build", "production"));
  });

  it("treats blank and whitespace-only values as missing", async () => {
    await writeFile(
      path.join(dir, ".env"),
      "VITE_API_KEY=   \nVITE_API_URL=https://api.example.test\n",
    );
    assert.throws(
      () => assertProductionViteEnv("build", "production"),
      /Missing or empty: VITE_API_KEY\./,
    );
  });

  it("keeps an empty process env value ahead of a file value", async () => {
    await writeFile(
      path.join(dir, ".env"),
      "VITE_API_KEY=Bearer from-file\nVITE_API_URL=https://api.example.test\n",
    );
    process.env.VITE_API_KEY = "";
    assert.throws(
      () => assertProductionViteEnv("build", "production"),
      /Missing or empty: VITE_API_KEY\./,
    );
  });

  it("lets a process env value fill a key the file does not set", async () => {
    await writeFile(path.join(dir, ".env"), "VITE_API_KEY=Bearer from-file\n");
    process.env.VITE_API_URL = "https://api.example.test";
    assert.doesNotThrow(() => assertProductionViteEnv("build", "production"));
  });

  it("does not run for the dev server or non-production builds", () => {
    assert.doesNotThrow(() => assertProductionViteEnv("serve", "development"));
    assert.doesNotThrow(() => assertProductionViteEnv("serve", "production"));
    assert.doesNotThrow(() => assertProductionViteEnv("build", "development"));
    assert.doesNotThrow(() => assertProductionViteEnv("build", "test"));
  });
});
