import { hashChapter, hashParagraph } from "./readAnchors";
import { resolveWorkId } from "./workSlugs";

/**
 * Temporary scroll place on a Father's work. Not a Bookmark, not synced to an account.
 * Keeps the page where it was when the reader leaves (Feedback, another tab of the site) and returns.
 */
export const READ_SCROLL_KEY = "patrista-read-scroll";

/** The same idea for a Bible chapter. */
export const BIBLE_SCROLL_KEY = "patrista-bible-scroll";

/** This navigation is a chosen place (Start reading, a chapter link, a bookmark). Not a return. */
export const READ_JUMP_KEY = "patrista-read-jump";

export function markReadJump(): void {
  try {
    sessionStorage.setItem(READ_JUMP_KEY, "1");
  } catch {
    /* storage unavailable */
  }
}

export function peekReadJump(): boolean {
  try {
    return sessionStorage.getItem(READ_JUMP_KEY) === "1";
  } catch {
    return false;
  }
}

export function clearReadJump(): void {
  try {
    sessionStorage.removeItem(READ_JUMP_KEY);
  } catch {
    /* storage unavailable */
  }
}

export type WorkScroll = {
  work: string;
  chapter: number;
  y: number;
  /** Paragraph number-link id, e.g. "ch-1-p8". */
  para?: string;
  /** That element's viewport top when the place was saved. */
  top?: number;
};

export type BibleScroll = {
  book: string;
  chapter: number;
  y: number;
  /** Verse element id, e.g. "v-14". */
  verse?: string;
  top?: number;
};

/** A link that already names a place: do not overlay the temporary scroll on it. */
export type JumpHint = {
  hash?: string;
  hl?: string | null;
  verse?: number | null;
  jump?: boolean;
};

export function jumpFromState(state: unknown): boolean {
  return Boolean(state && typeof state === "object" && (state as { jump?: unknown }).jump === true);
}

function workJumpBlocksRestore(hint: JumpHint): boolean {
  if (hint.jump) return true;
  if (hint.hl) return true;
  const hash = hint.hash || "";
  return Boolean(hashParagraph(hash) || hashChapter(hash));
}

function bibleJumpBlocksRestore(hint: JumpHint): boolean {
  if (hint.jump) return true;
  return Boolean(hint.verse && hint.verse > 0);
}

export function shouldRestoreWork(
  saved: WorkScroll | null,
  work: string,
  chapter: number,
  hint: JumpHint
): boolean {
  if (!saved || saved.work !== work || saved.chapter !== chapter) return false;
  return !workJumpBlocksRestore(hint);
}

export function shouldRestoreBible(
  saved: BibleScroll | null,
  book: string,
  chapter: number,
  hint: JumpHint
): boolean {
  if (!saved || saved.book !== book || saved.chapter !== chapter) return false;
  return !bibleJumpBlocksRestore(hint);
}

export function boxAtReadingLine(
  boxes: { id: string; top: number; bottom: number }[],
  lineY: number
): { id: string; top: number } | null {
  let hit: { id: string; top: number } | null = null;
  for (const b of boxes) {
    if (!b.id) continue;
    if (b.top <= lineY && b.bottom > lineY) hit = { id: b.id, top: b.top };
  }
  return hit;
}

/** Window scroll that puts the saved element back at the same viewport offset. */
export function restoreScrollY(
  saved: { y: number; top?: number },
  current: { scrollY: number; top?: number }
): number {
  if (saved.top == null || current.top == null) return Math.max(0, saved.y);
  return Math.max(0, current.scrollY + (current.top - saved.top));
}

function parseWork(raw: unknown): WorkScroll | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Partial<WorkScroll>;
  if (typeof o.work !== "string" || !o.work) return null;
  if (typeof o.chapter !== "number" || o.chapter < 1) return null;
  if (typeof o.y !== "number" || !Number.isFinite(o.y)) return null;
  const place: WorkScroll = { work: resolveWorkId(o.work), chapter: Math.floor(o.chapter), y: Math.max(0, o.y) };
  if (typeof o.para === "string" && o.para) place.para = o.para;
  if (typeof o.top === "number" && Number.isFinite(o.top)) place.top = o.top;
  return place;
}

function parseBible(raw: unknown): BibleScroll | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Partial<BibleScroll>;
  if (typeof o.book !== "string" || !o.book) return null;
  if (typeof o.chapter !== "number" || o.chapter < 1) return null;
  if (typeof o.y !== "number" || !Number.isFinite(o.y)) return null;
  const place: BibleScroll = { book: o.book, chapter: Math.floor(o.chapter), y: Math.max(0, o.y) };
  if (typeof o.verse === "string" && o.verse) place.verse = o.verse;
  if (typeof o.top === "number" && Number.isFinite(o.top)) place.top = o.top;
  return place;
}

export function saveWorkScroll(place: WorkScroll): void {
  try {
    localStorage.setItem(READ_SCROLL_KEY, JSON.stringify(place));
  } catch {
    /* storage unavailable */
  }
}

export function loadWorkScroll(): WorkScroll | null {
  try {
    return parseWork(JSON.parse(localStorage.getItem(READ_SCROLL_KEY) || "null"));
  } catch {
    return null;
  }
}

export function saveBibleScroll(place: BibleScroll): void {
  try {
    localStorage.setItem(BIBLE_SCROLL_KEY, JSON.stringify(place));
  } catch {
    /* storage unavailable */
  }
}

export function loadBibleScroll(): BibleScroll | null {
  try {
    return parseBible(JSON.parse(localStorage.getItem(BIBLE_SCROLL_KEY) || "null"));
  } catch {
    return null;
  }
}

function boxesFrom(root: HTMLElement, selector: string): { id: string; top: number; bottom: number }[] {
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).map((el) => {
    const rect = el.getBoundingClientRect();
    return { id: el.id, top: rect.top, bottom: rect.bottom };
  });
}

export function captureWorkScroll(root: HTMLElement, work: string, chapter: number): WorkScroll {
  const line = window.innerHeight * 0.33;
  const boxes = Array.from(root.querySelectorAll<HTMLElement>(".para")).map((para) => {
    const rect = para.getBoundingClientRect();
    const id = para.querySelector<HTMLElement>(".pnum[id]")?.id || para.id;
    return { id, top: rect.top, bottom: rect.bottom };
  });
  const hit = boxAtReadingLine(boxes, line);
  const fromPara = hit?.id.match(/^ch-(\d+)/);
  const place: WorkScroll = {
    work,
    chapter: fromPara ? Number(fromPara[1]) : chapter,
    y: window.scrollY
  };
  if (hit?.id) {
    place.para = hit.id;
    place.top = hit.top;
  }
  return place;
}

export function captureBibleScroll(root: HTMLElement, book: string, chapter: number): BibleScroll {
  const line = window.innerHeight * 0.33;
  const hit = boxAtReadingLine(boxesFrom(root, ".bible-verse[id]"), line);
  const place: BibleScroll = { book, chapter, y: window.scrollY };
  if (hit) {
    place.verse = hit.id;
    place.top = hit.top;
  }
  return place;
}

function applyPlace(id: string | undefined, saved: { y: number; top?: number }): void {
  const el = id ? document.getElementById(id) : null;
  const box = el?.closest(".para") || el?.closest(".bible-verse") || el;
  const y = restoreScrollY(saved, { scrollY: window.scrollY, top: box?.getBoundingClientRect().top });
  window.scrollTo(0, y);
}

/**
 * Put the page back where it was, and keep it there while neighbouring chapters load and push it.
 * Stops when the reader scrolls, or after a short settle.
 */
export function pinScrollPlace(id: string | undefined, saved: { y: number; top?: number }, ms = 1500): () => void {
  const pin = () => applyPlace(id, saved);
  pin();
  const ro = new ResizeObserver(pin);
  ro.observe(document.body);
  const stop = () => {
    ro.disconnect();
    window.clearTimeout(timer);
    window.removeEventListener("wheel", stop);
    window.removeEventListener("touchmove", stop);
  };
  const timer = window.setTimeout(stop, ms);
  window.addEventListener("wheel", stop, { passive: true });
  window.addEventListener("touchmove", stop, { passive: true });
  return stop;
}
