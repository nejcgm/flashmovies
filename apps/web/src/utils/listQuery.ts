/** Same filter order as workers/prerender-worker/src/list-filters.js and the sitemap. */
export const LIST_FILTER_PARAM_ORDER = [
  "with_genres",
  "primary_release_year",
  "first_air_date_year",
  "vote_average.gte",
  "vote_average.lte",
] as const;

const GENRE_ID_RE = /^\d+(,\d+)*$/;
const YEAR_RE = /^(19|20)\d{2}$/;
const RATING_RE = /^(10|\d(\.\d)?)$/;

export interface ListFilters {
  withGenres: string | null;
  primaryReleaseYear: string | null;
  firstAirDateYear: string | null;
  voteAverageGte: string | null;
  voteAverageLte: string | null;
}

function validFilterValue(value: string | null, pattern: RegExp): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return pattern.test(trimmed) ? trimmed : null;
}

export function parseListFilters(params: URLSearchParams): ListFilters {
  return {
    withGenres: validFilterValue(params.get("with_genres"), GENRE_ID_RE),
    primaryReleaseYear: validFilterValue(params.get("primary_release_year"), YEAR_RE),
    firstAirDateYear: validFilterValue(params.get("first_air_date_year"), YEAR_RE),
    voteAverageGte: validFilterValue(params.get("vote_average.gte"), RATING_RE),
    voteAverageLte: validFilterValue(params.get("vote_average.lte"), RATING_RE),
  };
}

/** Apex list canonical. Drops tracking params and fixes param order. */
export function canonicalListUrl(search: string): string {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  const params = new URLSearchParams(raw);
  const ordered = new URLSearchParams();
  const type = params.get("type");
  const listSearch = params.get("search");
  const title = params.get("title");
  if (type) ordered.set("type", type);
  if (listSearch) ordered.set("search", listSearch);
  for (const key of LIST_FILTER_PARAM_ORDER) {
    if (params.has(key)) ordered.set(key, params.get(key) ?? "");
  }
  if (title) ordered.set("title", title);
  const qs = ordered.toString();
  return `https://flashmovies.xyz/list-items${qs ? `?${qs}` : ""}`;
}

/** TMDB discover filters. Same keys the prerender worker appends. */
export function discoverFilterQuery(media: string, filters: ListFilters): string {
  const parts: string[] = [];
  if (filters.withGenres) parts.push(`with_genres=${filters.withGenres}`);
  if (filters.primaryReleaseYear && media === "movie") {
    parts.push(`primary_release_year=${filters.primaryReleaseYear}`);
  }
  if (filters.firstAirDateYear && media === "tv") {
    parts.push(`first_air_date_year=${filters.firstAirDateYear}`);
  }
  if (filters.voteAverageGte) parts.push(`vote_average.gte=${filters.voteAverageGte}`);
  if (filters.voteAverageLte) parts.push(`vote_average.lte=${filters.voteAverageLte}`);
  return parts.join("&");
}
