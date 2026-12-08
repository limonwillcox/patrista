import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { originalOf, translationsOf } from "../../server/query";
import { saveLastRead } from "../lib/lastRead";
import { recordReading } from "../lib/readingHistory";
import {
  captureWorkScroll,
  clearReadJump,
  jumpFromState,
  loadWorkScroll,
  peekReadJump,
  pinScrollPlace,
  saveWorkScroll,
  shouldRestoreWork
} from "../lib/readScroll";
import type { Passage, WorkChapterMeta, WorkOutline } from "../../server/types";
import { fetchChapter, fetchWork } from "../api/client";
import { ChapterDock } from "../components/ChapterDock";
import { DictionaryDock } from "../components/DictionaryDock";
import { WorkOverview } from "../components/WorkOverview";
import { ManuscriptButton } from "../components/manuscript/ManuscriptButton";
import { useManuscripts } from "../lib/useManuscripts";
import { DockNotch } from "../components/DockNotch";
import { readPath, resolveWorkId, staticWorkId, workIdForReadPath } from "../lib/workSlugs";
import { useApp } from "../context/AppContext";
import { chapterNumberForSlug, chapterPublicPath, parseFatherChapterPath } from "../lib/fatherPaths";
import { chapterAtReadingLine } from "../lib/readDocks";
import { OriginalParas, TranslationParas, type ParaMenuTarget } from "../components/reader/Paragraphs";
import { copyText } from "../lib/clipboard";
import { BookmarkButton } from "../components/BookmarkButton";
import { workBookmarkId, workPlaceBookmark } from "../lib/bookmarks";
import { bibliography, bibliographyHtml, editionFor, hashChapter, hashParagraph, paraAnchor, quoteWithCitation, quoteWithCitationHtml, shareText, translatorFor } from "../lib/readAnchors";
import { saintName } from "../lib/saintName";
import { attributionText, citationAuthor, hasAttribution } from "../../server/workMeta";
import { noteChange } from "../lib/accountSync";

const HL_COLORS = ["hl-yellow", "hl-green", "hl-blue", "hl-pink"] as const;

function versionLabel(id: string, versions: { id: string; label: string }[]): string {
  return versions.find((v) => v.id === id)?.label || id.toUpperCase();
}

function ChapterMount({ workId, children }: { workId: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) restoreHighlights(workId, ref.current);
  }, [workId, children]);
  return (
    <div className="chapter-mount" ref={ref}>
      {children}
    </div>
  );
}

type LangView = "translation" | "original" | "parallel";

function ChapterBody({
  passage,
  preferred,
  versions,
  view,
  onMenu
}: {
  passage: Passage;
  preferred: string;
  versions: { id: string; label: string; short: string; group: "translation" | "original" }[];
  view: LangView;
  onMenu: (t: ParaMenuTarget) => void;
}) {
  const transList = translationsOf(passage, versions);
  const trans = transList.find((v) => v.id === preferred) || transList[0];
  const orig = originalOf(passage);
  const lang = orig?.id === "grk" ? "grc" : "la";
  if (orig && view === "original") {
    return (
      <div className="passage">
        <OriginalParas paras={orig.paras} lang={lang} />
      </div>
    );
  }
  if (!trans) return <p className="empty">No text available.</p>;
  const english = <TranslationParas passage={passage} version={trans.id} onMenu={onMenu} />;
  if (orig && view === "parallel") {
    return (
      <div className="passage passage--parallel">
        <div className="passage-col">{english}</div>
        <div className="passage-col passage-col--orig">
          <OriginalParas paras={orig.paras} lang={lang} />
        </div>
      </div>
    );
  }
  return <div className="passage">{english}</div>;
}

const FIND_STOP = new Set(["the", "and", "of", "to", "in", "a", "is", "that", "for", "his", "her", "with", "not", "but", "was", "are"]);

/** What to mark for a search: the whole phrase, and its words in case the phrase is not on the page. */
function findNeedles(term: string): { phrase: string; words: string[] } {
  const phrase = term.replace(/["“”]/g, "").trim().toLowerCase();
  const words = phrase.split(/\s+/).filter((w) => w.length > 2 && !FIND_STOP.has(w));
  return { phrase, words: words.length > 1 ? words : [] };
}

function rangesFor(root: HTMLElement, needle: string): Range[] {
  const ranges: Range[] = [];
  root.querySelectorAll<HTMLElement>(".para").forEach((para) => {
    const walker = document.createTreeWalker(para, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      if (node.parentElement?.closest(".pnum, .fn, .para-notes-btn")) continue;
      const hay = (node.nodeValue || "").toLowerCase();
      let at = hay.indexOf(needle);
      while (at !== -1) {
        const r = document.createRange();
        r.setStart(node, at);
        r.setEnd(node, at + needle.length);
        ranges.push(r);
        at = hay.indexOf(needle, at + needle.length);
      }
    }
  });
  return ranges;
}

/** Marks search matches inside `root` with the CSS Highlight API (no DOM changes). Returns the needle it used. */
function markFindHits(root: HTMLElement, term: string): string | null {
  const { phrase, words } = findNeedles(term);
  if (phrase.length < 2) return null;
  let used: string | null = phrase;
  let ranges = rangesFor(root, phrase);
  if (!ranges.length && words.length) {
    ranges = words.flatMap((w) => rangesFor(root, w));
    used = words[0];
  }
  const reg = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
  const HighlightCtor = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  if (reg && HighlightCtor && ranges.length) reg.set("find-hit", new HighlightCtor(...ranges));
  return ranges.length ? used : null;
}

function paraTextNodes(para: HTMLElement): Text[] {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(para, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const p = (node as Text).parentElement;
      if (!p || p.closest(".pnum, .fn, .para-notes-btn") || !node.nodeValue) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  return nodes;
}

function offsetsOfElement(para: HTMLElement, el: Element): { start: number; end: number } | null {
  const nodes = paraTextNodes(para);
  let pos = 0;
  let start: number | null = null;
  let end: number | null = null;
  nodes.forEach((n) => {
    const inside = el.contains(n);
    if (inside && start == null) start = pos;
    pos += n.nodeValue?.length || 0;
    if (inside) end = pos;
  });
  return start == null || end == null ? null : { start, end };
}

function wrapParaOffsets(para: HTMLElement, start: number, end: number, color: string) {
  const nodes = paraTextNodes(para);
  const ops: { node: Text; a: number; b: number }[] = [];
  let pos = 0;
  nodes.forEach((n) => {
    const len = n.nodeValue?.length || 0;
    const a = Math.max(0, start - pos);
    const b = Math.min(len, end - pos);
    if (b > a) ops.push({ node: n, a, b });
    pos += len;
  });
  ops.reverse().forEach((op) => {
    const mid = op.a ? op.node.splitText(op.a) : op.node;
    mid.splitText(op.b - op.a);
    const span = document.createElement("span");
    span.className = "w " + color;
    mid.parentNode?.insertBefore(span, mid);
    span.appendChild(mid);
  });
}

function saveHighlights(work: string, root: HTMLElement) {
  const list: { key: string; start: number; end: number; color: string }[] = [];
  root.querySelectorAll(".para .w").forEach((el) => {
    const para = el.closest(".para") as HTMLElement | null;
    const color = HL_COLORS.find((c) => el.classList.contains(c));
    if (!para || !color) return;
    const off = offsetsOfElement(para, el);
    if (off && para.dataset.key) list.push({ key: para.dataset.key, start: off.start, end: off.end, color });
  });
  localStorage.setItem("fg-hl-" + work, JSON.stringify({ v: 2, list }));
  noteChange("fg-hl-" + work);
}

function aroundChapter(chapters: WorkChapterMeta[], n: number): number[] {
  const index = chapters.findIndex((c) => c.chapter === n);
  if (index < 0) return [];
  const nums = [chapters[index].chapter];
  if (index > 0) nums.push(chapters[index - 1].chapter);
  if (index + 1 < chapters.length) nums.push(chapters[index + 1].chapter);
  return nums;
}

function restoreHighlights(work: string, root: HTMLElement) {
  try {
    const raw = JSON.parse(localStorage.getItem("fg-hl-" + work) || "{}") as { v?: number; list?: { key: string; start: number; end: number; color: string }[] };
    const list = raw.v === 2 ? raw.list || [] : [];
    list.forEach((item) => {
      const para = root.querySelector('.para[data-key="' + item.key + '"]') as HTMLElement | null;
      if (!para || HL_COLORS.indexOf(item.color as (typeof HL_COLORS)[number]) === -1) return;
      wrapParaOffsets(para, item.start, item.end, item.color);
    });
  } catch {
    /* ignore */
  }
}

export function ReadPage() {
  const manuscripts = useManuscripts();
  const { catalog, version, setVersion, setActivePassage, mode, setMode, parallel, setParallel, showToast } = useApp();
  const location = useLocation();
  const chapterRoute = parseFatherChapterPath(location.pathname);
  const onChapterRoute = chapterRoute != null;
  const routeSlug = chapterRoute?.chapterSlug || "";
  const [params] = useSearchParams();
  const workId = resolveWorkId(
    chapterRoute?.workId || workIdForReadPath(location.pathname) || staticWorkId(location.pathname) || params.get("work") || "confessions"
  );
  const jumpChapter = params.get("chapter") || "";
  const findTerm = params.get("hl") || "";
  const chosenJump = jumpFromState(location.state) || peekReadJump();
  const [paraMenu, setParaMenu] = useState<ParaMenuTarget | null>(null);
  const langView: LangView = mode === "original" ? "original" : parallel ? "parallel" : "translation";
  const [outline, setOutline] = useState<WorkOutline | null>(null);
  const [texts, setTexts] = useState<Map<number, Passage>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const textsRef = useRef(texts);
  const inflightRef = useRef<Set<number>>(new Set());
  const inflightPromises = useRef(new Map<number, Promise<void>>());
  const generationRef = useRef(0);
  const [hl, setHl] = useState<{
    x: number;
    y: number;
    para: HTMLElement;
    range: Range;
    /** A highlight that was pressed, with no words selected: it can be recoloured or taken off. */
    mark?: HTMLElement;
    /** The selection touches words already highlighted, so Remove is offered. */
    canClear: boolean;
  } | null>(null);
  /** What last touched the page: a finger's selection ends with no mouse-up. */
  const lastPointer = useRef("mouse");
  const [currentChapter, setCurrentChapter] = useState(1);
  const jumpedRef = useRef<string | null>(null);
  const pendingJump = useRef<number | null>(null);
  const historyWork = useRef<string | null>(null);
  const savedScrollRef = useRef(loadWorkScroll());
  const restoredScrollRef = useRef(false);
  const readyToSaveScroll = useRef(false);
  const currentChapterRef = useRef(1);
  const pinStop = useRef<(() => void) | null>(null);
  textsRef.current = texts;

  function jumpToChapter(n: number) {
    pendingJump.current = n;
    setCurrentChapter(n);
    loadAround(n);
    jumpedRef.current = `${workId}:${n}`;
    const el = document.getElementById("ch-" + n);
    if (el) el.scrollIntoView({ behavior: "auto", block: "start" });
    const hash = "#ch-" + n;
    if (window.location.hash !== hash) {
      window.history.replaceState(window.history.state, "", hash);
    }
  }

  function jumpToSub(book: number, n: number) {
    jumpToChapter(book);
    const id = "ch-" + book + "-" + n;
    const tryScroll = (tries: number) => {
      const el = document.getElementById(id);
      if (el) el.scrollIntoView({ behavior: "auto", block: "start" });
      if (tries < 30 && (!el || pendingJump.current === book)) window.setTimeout(() => tryScroll(tries + 1), 100);
    };
    tryScroll(0);
  }

  useEffect(() => {
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    setOutline(null);
    setTexts(new Map());
    textsRef.current = new Map();
    inflightRef.current = new Set();
    inflightPromises.current = new Map();
    setError(null);
    const hashTarget = onChapterRoute ? null : hashChapter(location.hash);
    const hinted = hashTarget ?? Number(onChapterRoute ? "" : jumpChapter);
    if (!onChapterRoute) loadChapter(hinted || 1);
    fetchWork(workId)
      .then((data) => {
        if (generationRef.current === generation) setOutline(data);
      })
      .catch((err: unknown) => {
        if (generationRef.current === generation) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      if (generationRef.current === generation) generationRef.current += 1;
    };
  }, [workId, onChapterRoute, location.hash, jumpChapter]);

  const versions = catalog?.versions || [];
  const sample = useMemo(() => {
    if (!outline) return null;
    for (const ch of outline.chapters) {
      const passage = texts.get(ch.chapter);
      if (passage) return passage;
    }
    return null;
  }, [outline, texts]);
  const trans = sample ? translationsOf(sample, versions) : [];
  const hasOriginal = Boolean(sample && originalOf(sample));
  const preferred = useMemo(() => {
    if (!trans.length) return version;
    return trans.some((v) => v.id === version) ? version : trans[0].id;
  }, [trans, version]);

  const entryChapter = useMemo(() => {
    if (!outline) return null;
    if (onChapterRoute) {
      const fromSlug = chapterNumberForSlug(outline.chapters, routeSlug);
      if (fromSlug) return fromSlug;
    }
    const n = hashChapter(location.hash) ?? Number(jumpChapter);
    if (n && outline.chapters.some((c) => c.chapter === n)) return n;
    return outline.chapters[0]?.chapter ?? null;
  }, [outline, onChapterRoute, routeSlug, location.hash, jumpChapter]);

  const restoringScroll =
    entryChapter != null &&
    shouldRestoreWork(savedScrollRef.current, workId, entryChapter, {
      hash: location.hash,
      hl: findTerm,
      jump: chosenJump
    });

  const loadChapter = useCallback((n: number) => {
    if (textsRef.current.has(n)) return Promise.resolve();
    const existing = inflightPromises.current.get(n);
    if (existing) return existing;
    const generation = generationRef.current;
    inflightRef.current.add(n);
    const pending = fetchChapter(workId, n)
      .then((passage) => {
        if (generationRef.current !== generation) return;
        inflightRef.current.delete(n);
        setTexts((prev) => {
          if (prev.has(n)) return prev;
          const next = new Map(prev);
          next.set(n, passage);
          textsRef.current = next;
          return next;
        });
      })
      .catch(() => {
        if (generationRef.current === generation) inflightRef.current.delete(n);
      })
      .finally(() => {
        inflightPromises.current.delete(n);
      });
    inflightPromises.current.set(n, pending);
    return pending;
  }, [workId]);

  const loadAround = useCallback((n: number) => {
    if (!outline) return;
    aroundChapter(outline.chapters, n).forEach(loadChapter);
  }, [outline, loadChapter]);

  useEffect(() => {
    if (preferred && preferred !== version) setVersion(preferred);
  }, [preferred, version, setVersion]);

  useEffect(() => {
    const passage = entryChapter != null ? texts.get(entryChapter) || null : null;
    setActivePassage(passage);
    return () => setActivePassage(null);
  }, [entryChapter, texts, setActivePassage]);

  useEffect(() => {
    jumpedRef.current = null;
  }, [workId]);

  const scrollWorkRef = useRef(workId);
  useLayoutEffect(() => {
    if (scrollWorkRef.current === workId) return;
    scrollWorkRef.current = workId;
    savedScrollRef.current = loadWorkScroll();
    restoredScrollRef.current = false;
    readyToSaveScroll.current = false;
  }, [workId]);

  // Load the entry chapter (and its neighbours) as soon as the outline is known. This must not wait
  // for the entry chapter's own text: on a cold landing at /fathers/<author>/<work>/<chapter>/ nothing
  // else fetches it, so gating on texts.has(entryChapter) left every chapter body blank.
  useEffect(() => {
    if (entryChapter == null) return;
    loadAround(entryChapter);
  }, [entryChapter, loadAround]);

  useLayoutEffect(() => {
    if (!outline || !onChapterRoute || entryChapter == null || restoringScroll) return;
    const jumpKey = workId + ":path:" + entryChapter;
    if (jumpedRef.current === jumpKey) return;
    const el = document.getElementById("ch-" + entryChapter);
    if (!el) return;
    jumpedRef.current = jumpKey;
    // Keep the chapter pinned while its text and the chapter above it load in.
    pendingJump.current = entryChapter;
    el.scrollIntoView({ behavior: "auto", block: "start" });
  }, [outline, onChapterRoute, entryChapter, workId, restoringScroll]);

  // Remember the open work and chapter so the Read tab returns here, and keep a history of visits.
  // Wait until currentChapter matches the chapter we opened, so the default "1" is not stored first.
  useEffect(() => {
    if (!outline || outline.work.id !== workId) return;
    saveLastRead(workId, currentChapter);
    const opened = entryChapter ?? outline.chapters[0]?.chapter;
    if (historyWork.current !== workId) {
      if (opened != null && currentChapter !== opened) return;
      historyWork.current = workId;
    }
    const meta = outline.chapters.find((c) => c.chapter === currentChapter);
    const many = outline.chapters.length > 1;
    recordReading({
      id: workBookmarkId(workId, many ? currentChapter : 1),
      title: outline.work.title + (many && meta?.heading ? " — " + meta.heading : ""),
      note: outline.author.name,
      path:
        many && meta?.slug
          ? chapterPublicPath(outline.author.id, workId, meta.slug)
          : readPath(workId) + (many ? "#ch-" + currentChapter : "")
    });
  }, [outline, workId, currentChapter, entryChapter]);
  currentChapterRef.current = currentChapter;

  // Temporary scroll bookmark: put the page back where it was, unless this load is a real jump.
  useLayoutEffect(() => {
    if (restoredScrollRef.current) return;
    if (!restoringScroll || !savedScrollRef.current) {
      if (outline && entryChapter != null) {
        restoredScrollRef.current = true;
        readyToSaveScroll.current = true;
      }
      return;
    }
    if (!texts.has(savedScrollRef.current.chapter)) return;
    restoredScrollRef.current = true;
    readyToSaveScroll.current = true;
    pendingJump.current = null;
    setCurrentChapter(savedScrollRef.current.chapter);
    pinStop.current?.();
    pinStop.current = pinScrollPlace(savedScrollRef.current.para, savedScrollRef.current);
  }, [restoringScroll, texts, outline, entryChapter]);

  useEffect(() => {
    if (!outline) return;
    if (entryChapter != null) setCurrentChapter(entryChapter);
    else if (outline.chapters[0]) setCurrentChapter(outline.chapters[0].chapter);
  }, [outline, entryChapter]);

  useEffect(() => {
    if (!outline || !pageRef.current) return;
    const slugs = new Map(outline.chapters.map((c) => [c.chapter, c.slug]));
    const authorId = outline.work.author;
    const id = outline.work.id;
    const update = () => {
      const root = pageRef.current;
      if (!root) return;
      const line = window.innerHeight * 0.33;
      const sections = root.querySelectorAll<HTMLElement>(".book-chapter");
      if (!sections.length) return;
      const rects = Array.from(sections).map((sec) => {
        const rect = sec.getBoundingClientRect();
        return { chapter: Number(sec.dataset.ch), top: rect.top, bottom: rect.bottom };
      });
      const n = chapterAtReadingLine(rects, line);
      if (n != null) setCurrentChapter(n);
      if (readyToSaveScroll.current) {
        saveWorkScroll(captureWorkScroll(root, workId, n ?? currentChapterRef.current));
        clearReadJump();
      }
      if (!onChapterRoute || n == null) return;
      const slug = slugs.get(n);
      if (!slug) return;
      const path = chapterPublicPath(authorId, id, slug);
      if (window.location.pathname !== path) {
        window.history.replaceState(window.history.state, "", path);
      }
    };
    update();
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [outline, onChapterRoute, workId]);

  useEffect(() => {
    const persist = () => {
      if (!readyToSaveScroll.current || !pageRef.current) return;
      saveWorkScroll(captureWorkScroll(pageRef.current, workId, currentChapterRef.current));
      clearReadJump();
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") persist();
    };
    window.addEventListener("pagehide", persist);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      persist();
      window.removeEventListener("pagehide", persist);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [workId]);

  useEffect(() => {
    if (!outline || entryChapter == null || !texts.has(entryChapter) || !pageRef.current) return;
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((en) => {
          if (!en.isIntersecting) return;
          const ch = Number((en.target as HTMLElement).dataset.ch);
          if (ch) loadAround(ch);
        });
      },
      { rootMargin: "900px 0px" }
    );
    pageRef.current.querySelectorAll(".book-chapter").forEach((sec) => io.observe(sec));
    return () => io.disconnect();
  }, [outline, entryChapter, texts, loadAround]);

  useEffect(() => {
    if (onChapterRoute || !outline || restoringScroll) return;
    // A paragraph link scrolls to its paragraph (below), not to the top of its chapter.
    if (hashParagraph(location.hash)) return;
    const target = String(hashChapter(location.hash) ?? jumpChapter);
    if (!target) return;
    const jumpKey = `${workId}:${target}`;
    if (jumpedRef.current === jumpKey) return;
    const el = document.getElementById("ch-" + target);
    if (!el) return;
    jumpedRef.current = jumpKey;
    const n = Number(target);
    if (n) {
      pendingJump.current = n;
      loadAround(n);
    }
    const t = window.setTimeout(() => {
      el.scrollIntoView({ behavior: "auto", block: "start" });
    }, 50);
    return () => window.clearTimeout(t);
  }, [jumpChapter, location.hash, workId, outline, onChapterRoute, loadAround, restoringScroll]);

  useLayoutEffect(() => {
    const n = pendingJump.current;
    if (n == null || !texts.has(n)) return;
    const el = document.getElementById("ch-" + n);
    if (!el) return;
    const pin = () => {
      if (pendingJump.current !== n) return;
      el.scrollIntoView({ behavior: "auto", block: "start" });
    };
    pin();
    const observer = new ResizeObserver(pin);
    observer.observe(document.body);
    const timer = window.setTimeout(() => {
      if (pendingJump.current === n) pendingJump.current = null;
      observer.disconnect();
    }, 1200);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [texts]);

  useEffect(() => {
    const stop = () => {
      pendingJump.current = null;
    };
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchmove", stop, { passive: true });
    return () => {
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchmove", stop);
    };
  }, []);

  // Keep one element centred while chapters above it load and push it down; stop when the reader scrolls.
  const pinElement = useCallback((el: HTMLElement) => {
    pinStop.current?.();
    pendingJump.current = null;
    const pin = () => el.scrollIntoView({ behavior: "auto", block: "center" });
    pin();
    const ro = new ResizeObserver(pin);
    ro.observe(document.body);
    const stop = () => {
      ro.disconnect();
      window.clearTimeout(timer);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchmove", stop);
      if (pinStop.current === stop) pinStop.current = null;
    };
    const timer = window.setTimeout(stop, 1500);
    window.addEventListener("wheel", stop, { passive: true });
    window.addEventListener("touchmove", stop, { passive: true });
    pinStop.current = stop;
  }, []);
  useEffect(() => () => pinStop.current?.(), []);

  useEffect(() => {
    document.body.classList.add("route-read");
    return () => document.body.classList.remove("route-read");
  }, []);

  // A paragraph link (#ch-3-p12): scroll to that paragraph once its chapter is on the page, and flash it.
  const paraJumped = useRef<string | null>(null);
  useLayoutEffect(() => {
    const target = hashParagraph(location.hash);
    if (!target || !texts.has(target.chapter)) return;
    const key = workId + location.hash;
    if (paraJumped.current === key) return;
    const el = document.getElementById(paraAnchor(target.chapter, target.n));
    if (!el) return;
    paraJumped.current = key;
    pinElement(el);
    const para = el.closest(".para");
    para?.classList.add("para-flash");
    window.setTimeout(() => para?.classList.remove("para-flash"), 2600);
  }, [texts, location.hash, workId, pinElement]);

  // From search (?hl=word): mark every match on the page and bring the first one in the target chapter into view.
  const findJumped = useRef<string | null>(null);
  useEffect(() => {
    const root = pageRef.current;
    if (!findTerm || !root || entryChapter == null || !texts.has(entryChapter)) return;
    const needle = markFindHits(root, findTerm);
    const key = workId + ":" + entryChapter + ":" + findTerm;
    if (!needle || findJumped.current === key) return;
    const scope = document.getElementById("ch-" + entryChapter);
    const hit = Array.from(scope?.querySelectorAll<HTMLElement>(".para") ?? []).find((p) =>
      (p.textContent || "").toLowerCase().includes(needle)
    );
    if (!hit) return;
    findJumped.current = key;
    pinElement(hit);
  }, [texts, findTerm, workId, entryChapter, langView, pinElement]);
  useEffect(
    () => () => {
      (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights?.delete("find-hit");
    },
    [findTerm]
  );

  const isMark = (el: Element) => HL_COLORS.some((c) => el.classList.contains(c));
  /** Keep the bar on the screen: it is about 250px wide. */
  const barX = (x: number) => Math.max(8, Math.min(x, window.innerWidth - 258));

  /**
   * Open the highlight bar for the words selected. A mouse gives the point it was let go at; a finger
   * gives none, and the bar goes under the words, clear of the phone's own Copy menu above them.
   * Returns false when nothing in one paragraph is selected.
   */
  function barForSelection(point?: { x: number; y: number }): boolean {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
    const range = sel.getRangeAt(0);
    const startEl = range.startContainer.nodeType === 1 ? (range.startContainer as Element) : range.startContainer.parentElement;
    const endEl = range.endContainer.nodeType === 1 ? (range.endContainer as Element) : range.endContainer.parentElement;
    const para = startEl?.closest?.(".para") as HTMLElement | null;
    const para2 = endEl?.closest?.(".para") as HTMLElement | null;
    if (!para || para !== para2) return false;
    const rect = range.getBoundingClientRect();
    setHl({
      para,
      range: range.cloneRange(),
      canClear: Array.from(para.querySelectorAll(".w")).some((el) => isMark(el) && range.intersectsNode(el)),
      x: barX(point ? point.x : rect.left + rect.width / 2 - 125),
      y: point ? Math.max(78, point.y - 44) : Math.min(rect.bottom + 10, window.innerHeight - 52)
    });
    return true;
  }

  function onMouseUp(e: React.MouseEvent) {
    if (document.body.classList.contains("read-dict-pick")) return;
    if ((e.target as HTMLElement).closest("#hlBar")) return;
    if (barForSelection(lastPointer.current === "mouse" ? { x: e.clientX, y: e.clientY } : undefined)) return;
    // A press on words already highlighted, with nothing selected: offer to recolour or remove them.
    const mark = (e.target as HTMLElement).closest?.(".para .w") as HTMLElement | null;
    const para = mark?.closest(".para") as HTMLElement | null;
    if (mark && para && isMark(mark)) {
      const range = document.createRange();
      range.selectNodeContents(mark);
      const box = mark.getBoundingClientRect();
      setHl({ para, range, mark, canClear: true, x: barX(e.clientX - 60), y: Math.max(78, box.top - 44) });
      return;
    }
    setHl(null);
  }

  // A finger selects with a long press and lifts with no mouse-up, so on a phone the bar follows the
  // selection itself, a moment after it has stopped changing.
  const barRef = useRef(barForSelection);
  barRef.current = barForSelection;
  useEffect(() => {
    let timer = 0;
    const onDown = (e: PointerEvent) => {
      lastPointer.current = e.pointerType || "mouse";
    };
    const onChange = () => {
      if (lastPointer.current === "mouse" || document.body.classList.contains("read-dict-pick")) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed) barRef.current();
      }, 350);
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("selectionchange", onChange);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("selectionchange", onChange);
    };
  }, []);

  function applyHighlight(color: string) {
    if (!hl || !outline) return;
    if (!color) {
      // Take off the highlight that was pressed, or every highlight the selection touches.
      const marks = hl.mark ? [hl.mark] : Array.from(hl.para.querySelectorAll<HTMLElement>(".w")).filter((el) => isMark(el) && hl.range.intersectsNode(el));
      marks.forEach((el) => {
        const text = document.createTextNode(el.textContent || "");
        el.parentNode?.replaceChild(text, el);
      });
      hl.para.normalize();
    } else if (hl.mark) {
      // A pressed highlight changes colour in place.
      HL_COLORS.forEach((c) => hl.mark?.classList.remove(c));
      hl.mark.classList.add(color);
    } else {
      try {
        const span = document.createElement("span");
        span.className = "w " + color;
        hl.range.surroundContents(span);
      } catch {
        const span = document.createElement("span");
        span.className = "w " + color;
        span.appendChild(hl.range.extractContents());
        hl.range.insertNode(span);
      }
    }
    if (pageRef.current) saveHighlights(outline.work.id, pageRef.current);
    window.getSelection()?.removeAllRanges();
    setHl(null);
  }

  function paraUrl(chapter: number, n: number | null): string {
    if (!outline) return window.location.href;
    const meta = outline.chapters.find((c) => c.chapter === chapter);
    const base =
      outline.chapters.length > 1 && meta?.slug
        ? chapterPublicPath(outline.author.id, outline.work.id, meta.slug)
        : readPath(outline.work.id);
    const url = window.location.origin + base;
    return n ? url + "#" + paraAnchor(chapter, n) : url;
  }

  function citeParts(chapter: number, n: number | null) {
    const meta = outline?.chapters.find((c) => c.chapter === chapter);
    const cited = outline ? citationAuthor(outline.work, outline.author) : "";
    return {
      // A work the shelf Father did not (certainly) write is cited under its real author, or none.
      author: outline ? saintName(outline.author.id, cited, outline.author.name) : "",
      work: outline?.work.title || "",
      chapter: outline && outline.chapters.length > 1 ? meta?.heading || "" : "",
      n,
      translator: outline ? outline.work.translator || translatorFor(outline.work.id) : "",
      edition: outline ? outline.work.edition || editionFor(outline.work.series) : "",
      url: paraUrl(chapter, n)
    };
  }

  function placeOf(para: HTMLElement): { chapter: number; n: number | null } | null {
    const parsed = hashParagraph("#" + (para.querySelector("a.pnum")?.id || ""));
    if (parsed) return parsed;
    const ch = para.closest("[data-ch]")?.getAttribute("data-ch");
    const chapter = Number(ch);
    return Number.isFinite(chapter) && chapter > 0 ? { chapter, n: null } : null;
  }

  async function shareQuote(quote: string, parts: ReturnType<typeof citeParts>) {
    const text = shareText(quote, parts.author, parts.work);
    if (navigator.share) {
      try {
        await navigator.share({ title: parts.work, text, url: parts.url });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
    const ok = await copyText(text + "\n" + parts.url);
    showToast(ok ? "Share text copied" : "Could not copy");
  }

  async function paraAction(kind: "link" | "cite" | "quote" | "share") {
    if (!paraMenu) return;
    const parts = citeParts(paraMenu.chapter, paraMenu.n);
    const quote = paraMenu.text;
    setParaMenu(null);
    if (kind === "share") {
      await shareQuote(quote, parts);
      return;
    }
    const text = kind === "link" ? parts.url : kind === "cite" ? bibliography(parts) : quoteWithCitation(quote, parts);
    const html = kind === "cite" ? bibliographyHtml(parts) : kind === "quote" ? quoteWithCitationHtml(quote, parts) : undefined;
    const ok = await copyText(text, html);
    showToast(ok ? (kind === "link" ? "Link copied" : kind === "cite" ? "Citation copied" : "Quote copied") : "Could not copy");
  }

  async function selectionAction() {
    if (!hl || !outline) return;
    const place = placeOf(hl.para);
    const quote = hl.range.toString();
    if (!place || !quote.trim()) return;
    const parts = citeParts(place.chapter, place.n);
    window.getSelection()?.removeAllRanges();
    setHl(null);
    await shareQuote(quote, parts);
  }

  /** The letter or book in view as a place to come back to. */
  function bookmarkOf(chapter: number) {
    if (!outline) {
      return { id: "", title: "", note: "", path: "/" };
    }
    return workPlaceBookmark(outline, chapter);
  }

  async function copyViewCitation() {
    if (!outline) return;
    const parts = citeParts(currentChapter, null);
    const ok = await copyText(bibliography(parts), bibliographyHtml(parts));
    showToast(ok ? "Citation copied" : "Could not copy");
  }

  function chooseLang(next: LangView) {
    setMode(next === "original" ? "original" : "translation");
    setParallel(next === "parallel");
  }

  if (error) return <p className="empty">{error}</p>;
  if (!outline) return <p className="empty">Loading…</p>;
  if (!outline.chapters.length) return <p className="empty">This work did not load.</p>;

  const isConfessions = outline.work.id === "confessions";
  const subCount = outline.chapters.reduce((n, c) => n + (c.subs?.length ?? 0), 0);
  const firstWord = (outline.chapters[0]?.heading.split(" ")[0] || "").toLowerCase();
  const unitLabel = subCount
    ? (firstWord === "homily" ? "homilies" : "books") + " · " + subCount + " chapters"
    : isConfessions
      ? "books"
      : outline.chapters.length === 1
        ? "part"
        : "chapters";
  const editionNote = preferred ? versionLabel(preferred, versions) : "";
  const attributed = hasAttribution(outline.work);
  const sampleOriginal = sample ? originalOf(sample) : null;
  const originalName = sampleOriginal?.id === "grk" ? "Greek" : "Latin";

  return (
    <div ref={pageRef} className={"read-page" + (hasOriginal && langView === "parallel" ? " is-parallel" : "")} onMouseUp={onMouseUp}>
      <div className="read-docks">
        {outline.chapters.length > 1 ? (
          <DockNotch id="chapters" name="chapters">
            <ChapterDock
              chapters={outline.chapters}
              currentChapter={currentChapter}
              onJump={jumpToChapter}
              onJumpSub={jumpToSub}
              mark={bookmarkOf(currentChapter)}
            />
          </DockNotch>
        ) : null}
        <DockNotch id="dictionary" name="dictionary">
          <div className="read-dict-stack">
            <DictionaryDock workId={workId} />
            <button type="button" className="read-dict-bar" onClick={() => void copyViewCitation()}>
              Copy citation
            </button>
          </div>
        </DockNotch>
      </div>
      <div className="read-toolbar">
        <div>
          <h1 className="read-title">{outline.work.title}</h1>
          <div className="version-name">
            {attributed ? <span className="read-attribution">{attributionText(outline.work, outline.author)} · </span> : null}
            <Link className="read-author-link" to={"/fathers/" + encodeURIComponent(outline.author.id) + "/"}>
              {attributed ? "Shelved with " + outline.author.name : outline.author.name}
            </Link>{" "}
            · {outline.chapters.length} {unitLabel}
            {" · "}
            <Link className="read-print-link" to={"/print?work=" + encodeURIComponent(outline.work.id)}>
              Download PDF
            </Link>
            <BookmarkButton className="read-bookmark" mark={bookmarkOf(currentChapter)} />
            {manuscripts?.MANUSCRIPTS[outline.work.id] ? (
              <>
                {" · "}
                <ManuscriptButton className="read-print-link read-ms-link" workId={outline.work.id} title={outline.work.title} />
              </>
            ) : null}
          </div>
        </div>
        {hasOriginal ? (
          <div className="read-lang" role="group" aria-label="Language">
            <button type="button" aria-pressed={langView === "translation"} onClick={() => chooseLang("translation")}>
              English
            </button>
            <button type="button" aria-pressed={langView === "original"} onClick={() => chooseLang("original")}>
              {originalName}
            </button>
            <button type="button" aria-pressed={langView === "parallel"} onClick={() => chooseLang("parallel")}>
              Side by side
            </button>
          </div>
        ) : null}
      </div>
      <WorkOverview workId={outline.work.id} />
      {outline.chapters.map((p) => {
        const passage = texts.get(p.chapter);
        return (
          <section
            className={"book-chapter" + (passage ? "" : " is-unloaded")}
            id={"ch-" + p.chapter}
            data-ch={p.chapter}
            key={p.chapter}
          >
            <div className="read-chapter-head">
              <h2 className="heading">{p.heading}</h2>
              <BookmarkButton className="read-bookmark" mark={bookmarkOf(p.chapter)} />
            </div>
            <ChapterMount workId={outline.work.id}>
              {passage ? (
                <ChapterBody passage={passage} preferred={preferred} versions={versions} view={hasOriginal ? langView : "translation"} onMenu={setParaMenu} />
              ) : (
                <div className="chapter-placeholder" />
              )}
            </ChapterMount>
          </section>
        );
      })}
      <p className="copyright">
        <strong>{editionNote}</strong>
        . {englishCredit(outline.work)}{" "}
        Highlighting is stored only in this browser.{" "}
        <Link className="read-full" to={readPath(outline.work.id)}>
          The whole work
        </Link>
      </p>
      {paraMenu ? (
        <ParaMenu
          target={paraMenu}
          canShare={typeof navigator !== "undefined" && typeof navigator.share === "function"}
          onAction={paraAction}
          onClose={() => setParaMenu(null)}
        />
      ) : null}
      <div
        className={"hl-bar" + (hl ? " open" : "")}
        id="hlBar"
        style={hl ? { left: hl.x, top: hl.y } : undefined}
        onMouseDown={(e) => e.preventDefault()}
      >
        <button type="button" data-hl="hl-yellow" style={{ background: "#ffe566" }} title="Yellow" aria-label="Highlight yellow" onClick={() => applyHighlight("hl-yellow")} />
        <button type="button" data-hl="hl-green" style={{ background: "#7dcc70" }} title="Green" aria-label="Highlight green" onClick={() => applyHighlight("hl-green")} />
        <button type="button" data-hl="hl-blue" style={{ background: "#7eb6ff" }} title="Blue" aria-label="Highlight blue" onClick={() => applyHighlight("hl-blue")} />
        <button type="button" data-hl="hl-pink" style={{ background: "#ff8fb8" }} title="Pink" aria-label="Highlight pink" onClick={() => applyHighlight("hl-pink")} />
        {hl?.canClear ? (
          <button type="button" className="hl-action" onClick={() => applyHighlight("")}>
            Remove
          </button>
        ) : null}
        <button type="button" className="hl-action" onClick={() => void selectionAction()}>
          Share
        </button>
      </div>
    </div>
  );
}

function ParaMenu({
  target,
  canShare,
  onAction,
  onClose
}: {
  target: ParaMenuTarget;
  canShare: boolean;
  onAction: (kind: "link" | "cite" | "quote" | "share") => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector("button")?.focus({ preventScroll: true });
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    function onDown(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) onClose();
    }
    function onScroll() {
      onClose();
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("scroll", onScroll, { passive: true, once: true });
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("scroll", onScroll);
    };
  }, [onClose]);
  const left = Math.max(8, Math.min(target.x, window.innerWidth - 228));
  return (
    <div className="para-menu" ref={ref} role="menu" aria-label={"Paragraph " + target.n} style={{ left, top: target.y }}>
      <p className="para-menu-head">¶ {target.n}</p>
      <button type="button" role="menuitem" onClick={() => onAction("link")}>
        Copy link
      </button>
      <button type="button" role="menuitem" onClick={() => onAction("cite")}>
        Copy citation
      </button>
      <button type="button" role="menuitem" onClick={() => onAction("quote")}>
        Copy paragraph with citation
      </button>
      {canShare ? (
        <button type="button" role="menuitem" onClick={() => onAction("share")}>
          Share…
        </button>
      ) : null}
    </div>
  );
}

/** Where the English comes from: the work's own translator and edition when the catalog has them. */
function englishCredit(work: WorkOutline["work"]): string {
  if (work.translator || work.edition) {
    return "English: " + [work.translator ? "tr. " + work.translator : "", work.edition || ""].filter(Boolean).join(", ") + ".";
  }
  if (work.id === "confessions") return "English: E. B. Pusey (1838), Project Gutenberg eBook #3296.";
  if (work.series === "Whiston") return "English: William Whiston (1737), public domain.";
  if (/^(?:ANF|NPNF)/.test(work.series || "")) {
    return "Public-domain English from the Schaff ANF/NPNF editions. Series: " + work.series + ".";
  }
  return "Public-domain English translation" + (work.series ? " (" + work.series + ")" : "") + ".";
}
