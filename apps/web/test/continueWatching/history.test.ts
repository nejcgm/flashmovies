import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  CONTINUE_WATCHING_KEY,
  CONTINUE_WATCHING_LIMIT,
  CONTINUE_WATCHING_TITLE,
  addContinueWatching,
  continueWatchingFromPlayback,
  posterSrc,
  readContinueWatching,
  removeContinueWatching,
  type KeyValueStorage,
} from "../../src/utils/continueWatching.ts";

function memory(): KeyValueStorage & { raw: string | null } {
  let raw: string | null = null;
  return {
    get raw() {
      return raw;
    },
    getItem() {
      return raw;
    },
    setItem(_key: string, value: string) {
      raw = value;
    },
  };
}

describe("continue watching history", () => {
  it("uses the homepage row title", () => {
    assert.equal(CONTINUE_WATCHING_TITLE, "Continue watching");
    const home = readFileSync(new URL("../../src/pages/home/HomePage.tsx", import.meta.url), "utf8");
    const row = readFileSync(
      new URL("../../src/components/continue-watching/ContinueWatchingRow.tsx", import.meta.url),
      "utf8",
    );
    const watch = readFileSync(
      new URL("../../src/pages/full-movie/WatchMoviePage.tsx", import.meta.url),
      "utf8",
    );
    assert.match(home, /ContinueWatchingRow/);
    assert.match(row, /CONTINUE_WATCHING_TITLE/);
    assert.match(watch, /recordContinueWatchingInBrowser/);
  });

  it("adds newest first, updates a rewatch, and caps the list at 20", () => {
    const storage = memory();
    addContinueWatching(storage, {
      id: "1",
      type: "movie",
      title: "One",
      poster: "/one.jpg",
      watchedAt: 100,
    });
    addContinueWatching(storage, {
      id: "2",
      type: "tv",
      title: "Two",
      poster: "/two.jpg",
      watchedAt: 200,
    });
    const updated = addContinueWatching(storage, {
      id: "1",
      type: "movie",
      title: "One",
      poster: "/one-new.jpg",
      watchedAt: 300,
    });
    assert.deepEqual(
      updated.map((item) => item.id),
      ["1", "2"],
    );
    assert.equal(updated[0]?.poster, "/one-new.jpg");
    assert.equal(updated[0]?.watchedAt, 300);

    const cappedStorage = memory();
    let capped = readContinueWatching(cappedStorage);
    for (let index = 1; index <= CONTINUE_WATCHING_LIMIT + 1; index += 1) {
      capped = addContinueWatching(cappedStorage, {
        id: String(index),
        type: "movie",
        title: `Title ${index}`,
        poster: `/${index}.jpg`,
        watchedAt: index,
      });
    }
    assert.equal(CONTINUE_WATCHING_LIMIT, 20);
    assert.equal(capped.length, 20);
    assert.equal(capped[0]?.id, "21");
    assert.equal(capped.at(-1)?.id, "2");
    assert.equal(capped.some((item) => item.id === "1"), false);
    const stored = JSON.parse(cappedStorage.raw || "[]") as Array<{ id: string }>;
    assert.equal(stored.length, 20);
    assert.equal(cappedStorage.getItem(CONTINUE_WATCHING_KEY)?.includes('"id":"21"'), true);
  });

  it("removes one title and ignores invalid, empty, and blocked entries", () => {
    const storage = memory();
    addContinueWatching(storage, {
      id: "550",
      type: "movie",
      title: "Fight Club",
      poster: "/fight.jpg",
      watchedAt: 10,
    });
    addContinueWatching(storage, {
      id: "1396",
      type: "tv",
      title: "Breaking Bad",
      poster: "/bb.jpg",
      watchedAt: 20,
    });
    addContinueWatching(storage, {
      id: "1439112",
      type: "movie",
      title: "Blocked",
      poster: "/no.jpg",
      watchedAt: 30,
    });
    storage.setItem(
      CONTINUE_WATCHING_KEY,
      JSON.stringify([
        ...readContinueWatching(storage),
        { id: "nope", type: "person", title: "Skip", poster: "", watchedAt: 40 },
        { id: "12", type: "movie", title: "   ", poster: "", watchedAt: 50 },
        "not-an-entry",
      ]),
    );

    const read = readContinueWatching(storage);
    assert.deepEqual(
      read.map((item) => `${item.type}:${item.id}`),
      ["tv:1396", "movie:550"],
    );
    const removed = removeContinueWatching(storage, "550", "movie");
    assert.deepEqual(
      removed.map((item) => item.id),
      ["1396"],
    );
    assert.equal(removeContinueWatching(storage, "550", "tv").length, 1);
    assert.deepEqual(readContinueWatching(memory()), []);

    storage.setItem(CONTINUE_WATCHING_KEY, "{");
    assert.deepEqual(readContinueWatching(storage), []);
  });

  it("builds a history entry from the player page and a poster url", () => {
    const entry = continueWatchingFromPlayback({
      id: "550",
      type: "movie",
      title: " Fight Club ",
      poster: "/jSziioSwPVrOy9Yow3XhWIBDjq1.jpg",
      watchedAt: 5,
    });
    assert.deepEqual(entry, {
      id: "550",
      type: "movie",
      title: "Fight Club",
      poster: "/jSziioSwPVrOy9Yow3XhWIBDjq1.jpg",
      watchedAt: 5,
    });
    assert.equal(continueWatchingFromPlayback({
      id: "1439112",
      type: "movie",
      title: "Blocked",
      poster: "",
      watchedAt: 1,
    }), null);
    assert.equal(continueWatchingFromPlayback({
      id: null,
      type: "movie",
      title: "Missing",
      poster: "",
      watchedAt: 1,
    }), null);
    assert.equal(posterSrc(""), "/dark-mode-img-placeholder.png");
    assert.equal(posterSrc("/abc.jpg"), "https://image.tmdb.org/t/p/w500/abc.jpg");
    assert.equal(posterSrc("abc.jpg"), "https://image.tmdb.org/t/p/w500/abc.jpg");
    assert.equal(posterSrc("https://image.tmdb.org/t/p/w500/abc.jpg"), "https://image.tmdb.org/t/p/w500/abc.jpg");
  });
});

describe("homepage keeps Continue watching and drops Recently viewed", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

  it("has no Recently Viewed rows on the homepage", () => {
    const home = read("../../src/pages/home/HomePage.tsx");
    assert.doesNotMatch(home, /Recently Viewed/i);
    assert.doesNotMatch(home, /recentlyViewed/);
    assert.doesNotMatch(home, /useLocaleStorageList/);
  });

  it("shows Continue watching on top, before the Movies section", () => {
    const home = read("../../src/pages/home/HomePage.tsx");
    const row = home.indexOf("<ContinueWatchingRow");
    const movies = home.indexOf('<SectionDivider title="Movies"');
    assert.ok(row > 0 && movies > row);
    assert.match(home, /<ContinueWatchingRow shownRef=\{continueWatchingShown\} \/>/);
  });

  it("no longer records recently viewed titles on detail pages", () => {
    const info = read("../../src/pages/movie-info/MovieInfoPage.tsx");
    assert.doesNotMatch(info, /recentlyViewed/);
    assert.doesNotMatch(info, /useLocaleStorageList/);
    assert.equal(
      existsSync(new URL("../../src/utils/toLocaleStorageList.ts", import.meta.url)),
      false,
    );
  });

  it("keeps Continue watching on its own storage key", () => {
    assert.equal(CONTINUE_WATCHING_KEY, "fm_continue_watching");
    const util = read("../../src/utils/continueWatching.ts");
    assert.doesNotMatch(util, /recentlyViewed|toLocaleStorageList/);
  });
});

