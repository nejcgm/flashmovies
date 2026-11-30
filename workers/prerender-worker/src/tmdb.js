const TMDB_API = "https://api.themoviedb.org/3";
const TMDB_IMG = "https://image.tmdb.org/t/p";

/**
 * Reuse the SPA's VITE_API_KEY pattern: the env value is either a raw
 * TMDB v4 read token or already prefixed with "Bearer ".
 * @param {string | undefined} apiKey
 */
export function tmdbAuthorization(apiKey) {
  const raw = String(apiKey || "").trim();
  if (!raw) return "";
  return /^bearer\s+/i.test(raw) ? raw : `Bearer ${raw}`;
}

/**
 * @param {string | null | undefined} path
 * @param {"w500" | "w1280" | "w185"} size
 */
export function tmdbImageUrl(path, size = "w500") {
  if (!path) return "";
  if (path.startsWith("http")) return path;
  return `${TMDB_IMG}/${size}${path}`;
}

/**
 * @param {string} pathAndQuery path beginning after /3/
 * @param {string} apiKey
 * @param {typeof fetch} fetchImpl
 */
export async function fetchTmdb(pathAndQuery, apiKey, fetchImpl = fetch) {
  const auth = tmdbAuthorization(apiKey);
  if (!auth) {
    throw new Error("TMDB_API_KEY is not configured");
  }
  const path = pathAndQuery.replace(/^\//, "");
  const separator = path.includes("?") ? "&" : "?";
  const url = `${TMDB_API}/${path}${separator}language=en-US`;
  return fetchImpl(url, {
    method: "GET",
    headers: {
      accept: "application/json",
      authorization: auth,
    },
  });
}

/**
 * @param {Response} response
 */
async function readJsonOrNull(response) {
  if (response.status === 404) return { status: 404, data: null };
  if (!response.ok) return { status: response.status, data: null };
  return { status: response.status, data: await response.json() };
}

/**
 * Movie and TV detail pages can ask for recommendations and similar titles
 * on the same request (`append_to_response`). That stays one subrequest.
 * Person and watch pages keep the previous query.
 *
 * @param {"movie" | "tv" | "person"} type
 * @param {string} id
 * @param {string} apiKey
 * @param {typeof fetch} fetchImpl
 * @param {{ includeSimilar?: boolean }} [options]
 */
export async function fetchTmdbDetails(type, id, apiKey, fetchImpl = fetch, options = {}) {
  let query = "";
  if (type !== "person") {
    query =
      options.includeSimilar === true
        ? "append_to_response=credits,recommendations,similar"
        : "append_to_response=credits";
  }
  const path = query ? `${type}/${id}?${query}` : `${type}/${id}`;
  const response = await fetchTmdb(path, apiKey, fetchImpl);
  return readJsonOrNull(response);
}

/**
 * Map list-items search keys to TMDB list endpoints (same idea as
 * apps/web/src/client/tmdb.ts). Returns null when there is no cheap list.
 * @param {"movie" | "tv" | "person"} type
 * @param {string} search
 * @param {import("./list-filters.js").ListFilters} [filters]
 */
export function tmdbListPath(type, search, filters = {}) {
  let path = null;

  if (search === "trending_week") {
    if (type !== "person") path = `trending/${type}/week`;
  } else if (search === "trending_day") {
    if (type !== "person") path = `trending/${type}/day`;
  } else if (search === "year_highlights" && type === "movie") {
    const year = new Date().getFullYear();
    path = `discover/movie?include_adult=false&include_video=false&primary_release_year=${year}&vote_count.gte=200&sort_by=vote_average.desc`;
  } else if (search === "discover") {
    const extras =
      type === "movie"
        ? "include_adult=false&include_video=false"
        : "include_adult=false";
    path = `discover/${type}?${extras}&sort_by=popularity.desc`;
  } else {
    const allowed = new Set([
      "popular",
      "top_rated",
      "upcoming",
      "now_playing",
      "on_the_air",
      "airing_today",
    ]);
    if (allowed.has(search)) {
      path = `${type}/${search}`;
    }
  }

  if (!path) return null;

  if (search === "discover" && filters) {
    const discoverParts = [];
    if (filters.withGenres) discoverParts.push(`with_genres=${filters.withGenres}`);
    if (filters.primaryReleaseYear && type === "movie") {
      discoverParts.push(`primary_release_year=${filters.primaryReleaseYear}`);
    }
    if (filters.firstAirDateYear && type === "tv") {
      discoverParts.push(`first_air_date_year=${filters.firstAirDateYear}`);
    }
    if (filters.voteAverageGte) {
      discoverParts.push(`vote_average.gte=${filters.voteAverageGte}`);
    }
    if (filters.voteAverageLte) {
      discoverParts.push(`vote_average.lte=${filters.voteAverageLte}`);
    }
    if (discoverParts.length) {
      const joiner = path.includes("?") ? "&" : "?";
      path = `${path}${joiner}${discoverParts.join("&")}`;
    }
  }

  return path;
}

/** TMDB list pages are 20 results each; two pages fill LIST_LINKS_MAX. */
export const LIST_FETCH_PAGES = 2;

/**
 * @param {"movie" | "tv" | "person"} type
 * @param {string} search
 * @param {string} apiKey
 * @param {typeof fetch} fetchImpl
 * @param {import("./list-filters.js").ListFilters} [filters]
 * @param {{ pages?: number }} [options]
 */
export async function fetchTmdbList(type, search, apiKey, fetchImpl = fetch, filters = {}, options = {}) {
  const path = tmdbListPath(type, search, filters);
  if (!path) return { status: 204, data: null };
  const pages = options.pages ?? LIST_FETCH_PAGES;
  const joiner = path.includes("?") ? "&" : "?";
  const results = [];
  const seen = new Set();
  let status = 204;
  let firstData = null;

  for (let page = 1; page <= pages; page += 1) {
    const response = await fetchTmdb(`${path}${joiner}page=${page}`, apiKey, fetchImpl);
    const payload = await readJsonOrNull(response);
    if (!payload.data) {
      if (page === 1) return payload;
      break;
    }
    status = payload.status;
    if (!firstData) firstData = payload.data;
    const batch = Array.isArray(payload.data.results) ? payload.data.results : [];
    for (const item of batch) {
      if (!item?.id || seen.has(item.id)) continue;
      seen.add(item.id);
      results.push(item);
    }
    if (batch.length < 20) break;
  }

  return {
    status,
    data: firstData ? { ...firstData, results } : null,
  };
}
