import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BIBLE_SCROLL_KEY,
  READ_JUMP_KEY,
  READ_SCROLL_KEY,
  boxAtReadingLine,
  clearReadJump,
  jumpFromState,
  loadBibleScroll,
  loadWorkScroll,
  markReadJump,
  peekReadJump,
  restoreScrollY,
  saveBibleScroll,
  saveWorkScroll,
  shouldRestoreBible,
  shouldRestoreWork
} from "../src/lib/readScroll";

function memoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    length: 0,
    key: () => null
  } as unknown as Storage;
}

beforeEach(() => {
  globalThis.localStorage = memoryStorage();
  globalThis.sessionStorage = memoryStorage();
});

afterEach(() => {
  localStorage.removeItem(READ_SCROLL_KEY);
  localStorage.removeItem(BIBLE_SCROLL_KEY);
  sessionStorage.removeItem(READ_JUMP_KEY);
});

describe("shouldRestoreWork", () => {
  const saved = { work: "jerome-letters", chapter: 1, y: 1400, para: "ch-1-p8", top: 220 };

  it("restores the same work and chapter with no jump", () => {
    expect(shouldRestoreWork(saved, "jerome-letters", 1, {})).toBe(true);
  });

  it("does not restore a different work or chapter", () => {
    expect(shouldRestoreWork(saved, "confessions", 1, {})).toBe(false);
    expect(shouldRestoreWork(saved, "jerome-letters", 2, {})).toBe(false);
    expect(shouldRestoreWork(null, "jerome-letters", 1, {})).toBe(false);
  });

  it("yields to a chapter hash, paragraph hash, search hit, or bookmark jump", () => {
    expect(shouldRestoreWork(saved, "jerome-letters", 1, { hash: "#ch-1" })).toBe(false);
    expect(shouldRestoreWork(saved, "jerome-letters", 1, { hash: "#ch-1-p12" })).toBe(false);
    expect(shouldRestoreWork(saved, "jerome-letters", 1, { hl: "innocentius" })).toBe(false);
    expect(shouldRestoreWork(saved, "jerome-letters", 1, { jump: true })).toBe(false);
  });
});

describe("shouldRestoreBible", () => {
  const saved = { book: "jo", chapter: 1, y: 800, verse: "v-14", top: 180 };

  it("restores the same Bible chapter with no verse link", () => {
    expect(shouldRestoreBible(saved, "jo", 1, {})).toBe(true);
  });

  it("does not restore a different book or chapter", () => {
    expect(shouldRestoreBible(saved, "mt", 1, {})).toBe(false);
    expect(shouldRestoreBible(saved, "jo", 2, {})).toBe(false);
  });

  it("yields to a verse link or bookmark jump", () => {
    expect(shouldRestoreBible(saved, "jo", 1, { verse: 14 })).toBe(false);
    expect(shouldRestoreBible(saved, "jo", 1, { jump: true })).toBe(false);
  });
});

describe("storage", () => {
  it("round-trips a work scroll place", () => {
    saveWorkScroll({ work: "jerome-letters", chapter: 1, y: 1400, para: "ch-1-p8", top: 220 });
    expect(loadWorkScroll()).toEqual({ work: "jerome-letters", chapter: 1, y: 1400, para: "ch-1-p8", top: 220 });
  });

  it("round-trips a Bible scroll place", () => {
    saveBibleScroll({ book: "jo", chapter: 1, y: 800, verse: "v-14", top: 180 });
    expect(loadBibleScroll()).toEqual({ book: "jo", chapter: 1, y: 800, verse: "v-14", top: 180 });
  });

  it("ignores garbage", () => {
    localStorage.setItem(READ_SCROLL_KEY, "{");
    expect(loadWorkScroll()).toBe(null);
    localStorage.setItem(BIBLE_SCROLL_KEY, "nope");
    expect(loadBibleScroll()).toBe(null);
  });
});

describe("boxAtReadingLine", () => {
  const boxes = [
    { id: "ch-1-p1", top: 80, bottom: 200 },
    { id: "ch-1-p2", top: 200, bottom: 480 },
    { id: "ch-1-p3", top: 480, bottom: 900 }
  ];

  it("returns the box that holds the reading line", () => {
    expect(boxAtReadingLine(boxes, 260)).toEqual({ id: "ch-1-p2", top: 200 });
  });

  it("returns null when nothing is on the line", () => {
    expect(boxAtReadingLine(boxes, 20)).toBe(null);
    expect(boxAtReadingLine([], 100)).toBe(null);
  });
});

describe("restoreScrollY", () => {
  it("keeps the element at the same viewport offset when it is still on the page", () => {
    expect(restoreScrollY({ y: 1400, top: 220 }, { scrollY: 0, top: 1620 })).toBe(1400);
  });

  it("falls back to the saved window scroll when the element is gone", () => {
    expect(restoreScrollY({ y: 1400 }, { scrollY: 0 })).toBe(1400);
  });
});

describe("jumpFromState", () => {
  it("reads a bookmark or Start-reading jump", () => {
    expect(jumpFromState({ jump: true })).toBe(true);
    expect(jumpFromState({})).toBe(false);
    expect(jumpFromState(null)).toBe(false);
  });
});

describe("read jump flag", () => {
  it("marks a Start-reading or bookmark navigation until it is cleared", () => {
    expect(peekReadJump()).toBe(false);
    markReadJump();
    expect(peekReadJump()).toBe(true);
    expect(shouldRestoreWork({ work: "didache", chapter: 1, y: 400 }, "didache", 1, { jump: peekReadJump() })).toBe(
      false
    );
    clearReadJump();
    expect(peekReadJump()).toBe(false);
  });
});
