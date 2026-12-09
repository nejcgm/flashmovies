export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const CONTINUE_WATCHING_KEY = "fm_continue_watching";
export const CONTINUE_WATCHING_LIMIT = 20;
export const CONTINUE_WATCHING_TITLE = "Continue watching";
export const CONTINUE_WATCHING_EVENT = "flashmovies:continue-watching";
const BLOCKED_MOVIE_ID = "1439112";
const POSTER_BASE = "https://image.tmdb.org/t/p/w500";
const POSTER_PLACEHOLDER = "/dark-mode-img-placeholder.png";

export interface ContinueWatchingEntry {
  id: string;
  type: "movie" | "tv";
  title: string;
  poster: string;
  watchedAt: number;
}

export interface ContinueWatchingInput {
  id: string;
  type: "movie" | "tv";
  title: string;
  poster?: string | null;
  watchedAt?: number;
}

function isBlocked(entry: { id: string; type: string }): boolean {
  return entry.type === "movie" && entry.id === BLOCKED_MOVIE_ID;
}

export function normalizeContinueWatchingEntry(raw: unknown): ContinueWatchingEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const id = String(record.id ?? "").trim();
  if (!/^\d+$/.test(id)) return null;
  const type = record.type === "movie" || record.type === "tv" ? record.type : null;
  if (!type) return null;
  const title = typeof record.title === "string" ? record.title.trim() : "";
  if (!title) return null;
  const poster = typeof record.poster === "string" ? record.poster.trim() : "";
  const watchedAt =
    typeof record.watchedAt === "number" && Number.isFinite(record.watchedAt) ? record.watchedAt : 0;
  const entry: ContinueWatchingEntry = { id, type, title, poster, watchedAt };
  if (isBlocked(entry)) return null;
  return entry;
}

function normalizeList(value: unknown): ContinueWatchingEntry[] {
  if (!Array.isArray(value)) return [];
  const items: ContinueWatchingEntry[] = [];
  for (const raw of value) {
    const entry = normalizeContinueWatchingEntry(raw);
    if (!entry) continue;
    const existing = items.findIndex((item) => item.id === entry.id && item.type === entry.type);
    if (existing >= 0) {
      if (entry.watchedAt >= items[existing].watchedAt) items[existing] = entry;
      continue;
    }
    items.push(entry);
  }
  items.sort((a, b) => b.watchedAt - a.watchedAt || a.title.localeCompare(b.title));
  return items.slice(0, CONTINUE_WATCHING_LIMIT);
}

export function readContinueWatching(storage: KeyValueStorage): ContinueWatchingEntry[] {
  try {
    const raw = storage.getItem(CONTINUE_WATCHING_KEY);
    if (!raw) return [];
    return normalizeList(JSON.parse(raw));
  } catch {
    return [];
  }
}

function writeContinueWatching(storage: KeyValueStorage, entries: ContinueWatchingEntry[]): void {
  storage.setItem(CONTINUE_WATCHING_KEY, JSON.stringify(entries));
}

export function addContinueWatching(
  storage: KeyValueStorage,
  input: ContinueWatchingInput,
  now = Date.now(),
): ContinueWatchingEntry[] {
  const entry = normalizeContinueWatchingEntry({
    ...input,
    watchedAt: input.watchedAt ?? now,
  });
  const current = readContinueWatching(storage);
  if (!entry) return current;
  const rest = current.filter((item) => !(item.id === entry.id && item.type === entry.type));
  const next = normalizeList([entry, ...rest]);
  writeContinueWatching(storage, next);
  return next;
}

export function removeContinueWatching(
  storage: KeyValueStorage,
  id: string,
  type: string,
): ContinueWatchingEntry[] {
  const next = readContinueWatching(storage).filter((item) => !(item.id === id && item.type === type));
  writeContinueWatching(storage, next);
  return next;
}

export function posterSrc(poster: string): string {
  if (!poster) return POSTER_PLACEHOLDER;
  if (/^https?:\/\//i.test(poster)) return poster;
  return `${POSTER_BASE}${poster.startsWith("/") ? poster : `/${poster}`}`;
}

export function continueWatchingFromPlayback(input: {
  id: string | null;
  type: string | null;
  title: string;
  poster?: string | null;
  watchedAt: number;
}): ContinueWatchingInput | null {
  if (!input.id || (input.type !== "movie" && input.type !== "tv")) return null;
  const entry = normalizeContinueWatchingEntry({
    id: input.id,
    type: input.type,
    title: input.title,
    poster: input.poster ?? "",
    watchedAt: input.watchedAt,
  });
  return entry;
}

function browserLocalStorage(): KeyValueStorage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function readContinueWatchingInBrowser(): ContinueWatchingEntry[] {
  const storage = browserLocalStorage();
  if (!storage) return [];
  return readContinueWatching(storage);
}

export function recordContinueWatchingInBrowser(input: ContinueWatchingInput): ContinueWatchingEntry[] | null {
  const storage = browserLocalStorage();
  if (!storage) return null;
  const next = addContinueWatching(storage, input);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CONTINUE_WATCHING_EVENT));
  }
  return next;
}

export function removeContinueWatchingInBrowser(id: string, type: string): ContinueWatchingEntry[] {
  const storage = browserLocalStorage();
  if (!storage) return [];
  const next = removeContinueWatching(storage, id, type);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CONTINUE_WATCHING_EVENT));
  }
  return next;
}
