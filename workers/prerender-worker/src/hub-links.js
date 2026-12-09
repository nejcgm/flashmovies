import { formatListTitle } from "./text.js";

/**
 * Genre, year and rating list hubs already listed in the sitemaps.
 * Used to deepen the crawler link graph from browse pages. Link text is
 * the existing title slug, not new marketing copy.
 */

export const MOVIE_GENRE_HUBS = [
  [28, "action-movies"],
  [12, "adventure-movies"],
  [16, "animation-movies"],
  [35, "comedy-movies"],
  [80, "crime-movies"],
  [99, "documentary-movies"],
  [18, "drama-movies"],
  [10751, "family-movies"],
  [14, "fantasy-movies"],
  [36, "history-movies"],
  [27, "horror-movies"],
  [10402, "music-movies"],
  [9648, "mystery-movies"],
  [10749, "romance-movies"],
  [878, "science-fiction-movies"],
  [53, "thriller-movies"],
  [10752, "war-movies"],
  [37, "western-movies"],
];

export const TV_GENRE_HUBS = [
  [10759, "action-and-adventure-shows"],
  [16, "animation-shows"],
  [35, "comedy-shows"],
  [80, "crime-shows"],
  [99, "documentary-shows"],
  [18, "drama-shows"],
  [10751, "family-shows"],
  [9648, "mystery-shows"],
  [10765, "sci-fi-and-fantasy-shows"],
  [37, "western-shows"],
];

export const RATING_BANDS = [
  ["8", "10", "highly-rated"],
  ["7", "8", "good-rated"],
  ["6", "7", "decent-rated"],
];

export const HUB_YEAR_START = 2015;

/**
 * @param {Date} [now]
 * @returns {number}
 */
export function hubHighlightYear(now = new Date()) {
  return now.getFullYear();
}

/**
 * @param {number} genreId
 * @param {string} title
 * @param {"movie" | "tv"} type
 */
export function genreHubLink(genreId, title, type) {
  return {
    href: `/list-items?type=${type}&search=discover&with_genres=${genreId}&title=${title}`,
    text: formatListTitle(title),
  };
}

/**
 * @param {number} year
 * @param {"movie" | "tv"} type
 */
export function yearHubLink(year, type) {
  const title = type === "tv" ? `${year}-tv-shows` : `${year}-movies`;
  const yearParam = type === "tv" ? `first_air_date_year=${year}` : `primary_release_year=${year}`;
  return {
    href: `/list-items?type=${type}&search=discover&${yearParam}&title=${title}`,
    text: formatListTitle(title),
  };
}

/**
 * @param {string} gte
 * @param {string} lte
 * @param {string} label
 * @param {"movie" | "tv"} type
 */
export function ratingHubLink(gte, lte, label, type) {
  const title = type === "tv" ? `${label}-tv-shows` : `${label}-movies`;
  return {
    href: `/list-items?type=${type}&search=discover&vote_average.gte=${gte}&vote_average.lte=${lte}&title=${title}`,
    text: formatListTitle(title),
  };
}

/**
 * @param {"movie" | "tv"} type
 * @param {Date} [now]
 */
export function genreHubLinks(type) {
  const hubs = type === "tv" ? TV_GENRE_HUBS : MOVIE_GENRE_HUBS;
  return hubs.map(([id, title]) => genreHubLink(id, title, type));
}

/**
 * @param {"movie" | "tv"} type
 * @param {Date} [now]
 */
export function yearHubLinks(type, now = new Date()) {
  const year = hubHighlightYear(now);
  const links = [];
  for (let value = year; value >= HUB_YEAR_START; value -= 1) {
    links.push(yearHubLink(value, type));
  }
  return links;
}

/**
 * @param {"movie" | "tv"} type
 */
export function ratingHubLinks(type) {
  return RATING_BANDS.map(([gte, lte, label]) => ratingHubLink(gte, lte, label, type));
}

function hasDiscoverFilters(filters = {}) {
  return Boolean(
    filters.withGenres ||
      filters.primaryReleaseYear ||
      filters.firstAirDateYear ||
      filters.voteAverageGte ||
      filters.voteAverageLte,
  );
}

/**
 * Extra crawler nav on /list-items discover hubs so genre, year and rating
 * pages are reachable from the browse-by-genre pages already in the footer.
 *
 * @param {object} route
 * @param {Date} [now]
 * @returns {Array<{ title: string, links: Array<{ href: string, text: string }> }>}
 */
export function listPageHubSections(route, now = new Date()) {
  if (!route || route.pathname !== "/list-items") return [];
  if (route.listSearch !== "discover") return [];
  const type = route.type === "tv" ? "tv" : route.type === "movie" ? "movie" : null;
  if (!type) return [];

  const filters = route.listFilters || {};
  const generic = !hasDiscoverFilters(filters);
  const sections = [];

  if (generic || filters.withGenres) {
    sections.push({ title: "Genres", links: genreHubLinks(type) });
  }
  if (generic || filters.primaryReleaseYear || filters.firstAirDateYear) {
    sections.push({ title: "Years", links: yearHubLinks(type, now) });
  }
  if (generic || filters.voteAverageGte || filters.voteAverageLte) {
    sections.push({ title: "Ratings", links: ratingHubLinks(type) });
  }
  return sections;
}
