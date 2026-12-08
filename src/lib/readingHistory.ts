import { useEffect, useState } from "react";
import { READING_HISTORY_KEY } from "../../server/syncKeys";
import { noteChange, onRemoteChange } from "./accountSync";

/**
 * Places a reader has already opened: a chapter or letter of a Father's work, with when they
 * last read it. Kept in this browser like bookmarks; follows the account once they have signed in.
 * One row per work and chapter. Coming back to the same place updates that row instead of adding
 * another.
 */
export type HistoryEntry = {
  /** "work:confessions:3": one row per work and chapter. */
  id: string;
  /** What the reader sees: "The Confessions — Book III". */
  title: string;
  /** Under the title: the Father's name. */
  note: string;
  /** Where it opens, from the site's root. */
  path: string;
  /** When it was last read (ms), so the newest come first. */
  at: number;
};

const KEY = READING_HISTORY_KEY;
export const HISTORY_MAX = 200;
let cache: HistoryEntry[] | null = null;
const listeners = new Set<() => void>();

/** Stored text to a clean list: anything unreadable or misshapen is left out. */
export function parseHistory(raw: string | null): HistoryEntry[] {
  try {
    const list = JSON.parse(raw || "[]") as unknown;
    if (!Array.isArray(list)) return [];
    return list.filter(
      (e): e is HistoryEntry =>
        !!e && typeof e.id === "string" && typeof e.title === "string" && typeof e.path === "string" && e.path.startsWith("/")
    );
  } catch {
    return [];
  }
}

/** The list with this place at the front. The same work and chapter is one row, updated. Newest first. */
export function recordIn(list: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  return [entry, ...list.filter((e) => e.id !== entry.id)].slice(0, HISTORY_MAX);
}

/** Two browsers' lists joined: every place once, the newer copy of each, newest first. */
export function mergeHistory(local: HistoryEntry[], remote: HistoryEntry[]): HistoryEntry[] {
  const by = new Map<string, HistoryEntry>();
  for (const e of [...remote, ...local]) {
    const have = by.get(e.id);
    if (!have || (e.at || 0) >= (have.at || 0)) by.set(e.id, e);
  }
  return [...by.values()].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, HISTORY_MAX);
}

function load(): HistoryEntry[] {
  if (cache) return cache;
  try {
    cache = parseHistory(localStorage.getItem(KEY));
  } catch {
    cache = [];
  }
  return cache;
}

function store(next: HistoryEntry[]): void {
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private window: kept for this visit only */
  }
  listeners.forEach((f) => f());
  noteChange(KEY);
}

/** Remember this place as read now. The same work and chapter stays one row. */
export function recordReading(entry: Omit<HistoryEntry, "at">): void {
  if (!entry.id || !entry.path.startsWith("/")) return;
  store(recordIn(load(), { ...entry, at: Date.now() }));
}

export function removeHistory(id: string): void {
  store(load().filter((e) => e.id !== id));
}

// History arrived from the account: drop the copy in memory and redraw.
onRemoteChange((key) => {
  if (key !== KEY) return;
  cache = null;
  listeners.forEach((f) => f());
});

/** All visits, newest first, updating when any change. */
export function useReadingHistory(): HistoryEntry[] {
  const [, rerender] = useState(0);
  useEffect(() => {
    const f = () => rerender((x) => x + 1);
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  }, []);
  return load();
}
