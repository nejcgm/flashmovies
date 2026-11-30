import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, "../../..");
const REPO_ROOT = path.resolve(WEB_ROOT, "../..");

export const PRIORITY_URLS_REL = "docs/seo/priority-urls.txt";
export const POPULAR_TITLES_REL = "workers/prerender-worker/src/popular-titles.json";

/**
 * @typedef {{ movieIds: number[], tvIds: number[], personIds: number[] }} PriorityCatalog
 */

/**
 * @param {string} raw
 * @returns {PriorityCatalog}
 */
export function parsePriorityUrls(raw) {
  const movieIds = [];
  const tvIds = [];
  const personIds = [];

  for (const line of String(raw || "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    let url;
    try {
      url = new URL(trimmed);
    } catch {
      continue;
    }
    const pathname = url.pathname.replace(/\/+$/, "") || "/";
    if (pathname !== "/movie-info") continue;
    const type = url.searchParams.get("type") || "";
    const id = Number.parseInt(url.searchParams.get("id") || "", 10);
    if (!Number.isInteger(id) || id <= 0) continue;
    if (type === "movie") movieIds.push(id);
    else if (type === "tv") tvIds.push(id);
    else if (type === "person") personIds.push(id);
  }

  return { movieIds, tvIds, personIds };
}

/**
 * @param {unknown} entries
 * @returns {PriorityCatalog}
 */
export function parsePopularTitles(entries) {
  const movieIds = [];
  const tvIds = [];
  const personIds = [];
  if (!Array.isArray(entries)) return { movieIds, tvIds, personIds };
  for (const entry of entries) {
    const id = Number.parseInt(String(entry?.id ?? ""), 10);
    const type = String(entry?.type || "");
    if (!Number.isInteger(id) || id <= 0) continue;
    if (type === "movie") movieIds.push(id);
    else if (type === "tv") tvIds.push(id);
    else if (type === "person") personIds.push(id);
  }
  return { movieIds, tvIds, personIds };
}

/**
 * @param {PriorityCatalog[]} lists
 * @returns {PriorityCatalog}
 */
export function mergePriorityCatalogs(...lists) {
  const movieIds = [];
  const tvIds = [];
  const personIds = [];
  const seenMovie = new Set();
  const seenTv = new Set();
  const seenPerson = new Set();
  for (const list of lists) {
    for (const id of list?.movieIds || []) {
      if (seenMovie.has(id)) continue;
      seenMovie.add(id);
      movieIds.push(id);
    }
    for (const id of list?.tvIds || []) {
      if (seenTv.has(id)) continue;
      seenTv.add(id);
      tvIds.push(id);
    }
    for (const id of list?.personIds || []) {
      if (seenPerson.has(id)) continue;
      seenPerson.add(id);
      personIds.push(id);
    }
  }
  return { movieIds, tvIds, personIds };
}

/**
 * @param {string} filePath
 * @returns {string}
 */
function readOptional(filePath) {
  try {
    return readFileSync(filePath, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") return "";
    throw error;
  }
}

/**
 * Load id lists from docs/seo/priority-urls.txt and the crawler popular-titles.json.
 *
 * @param {{ repoRoot?: string, priorityUrlsPath?: string, popularTitlesPath?: string }} [options]
 * @returns {PriorityCatalog}
 */
export function loadPriorityCatalogIds(options = {}) {
  const repoRoot = options.repoRoot || REPO_ROOT;
  const priorityPath = options.priorityUrlsPath || path.join(repoRoot, PRIORITY_URLS_REL);
  const popularPath = options.popularTitlesPath || path.join(repoRoot, POPULAR_TITLES_REL);

  const fromUrls = parsePriorityUrls(readOptional(priorityPath));
  let fromPopular = { movieIds: [], tvIds: [], personIds: [] };
  const popularRaw = readOptional(popularPath);
  if (popularRaw) {
    fromPopular = parsePopularTitles(JSON.parse(popularRaw));
  }
  return mergePriorityCatalogs(fromUrls, fromPopular);
}
