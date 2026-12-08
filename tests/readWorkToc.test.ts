import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));

describe("in-app work chapter index", () => {
  it("omits Start reading and the title chapter dropdown; the Chapters dock handles navigation", () => {
    const src = readFileSync(join(here, "../src/pages/ReadPage.tsx"), "utf8");
    expect(src).not.toContain("Start reading");
    expect(src).not.toContain("start-reading");
    expect(src).not.toContain('className="chapter-index"');
    expect(src).toContain("<ChapterDock");
    expect(src).toContain("mark={bookmarkOf(currentChapter)}");
    expect(src).toContain("<WorkOverview");
  });

  it("mounts ChapterDock in a shared read-docks stack and drops inert toolbar nav", () => {
    const src = readFileSync(join(here, "../src/pages/ReadPage.tsx"), "utf8");
    expect(src).toContain("ChapterDock");
    expect(src).toContain('className="read-docks"');
    expect(src).not.toMatch(/className="nav-chap"/);
  });

  it("puts a ribbon beside each letter or book heading, not only the work title", () => {
    const src = readFileSync(join(here, "../src/pages/ReadPage.tsx"), "utf8");
    const start = src.indexOf("{outline.chapters.map((p) => {");
    expect(start).toBeGreaterThan(-1);
    const section = src.slice(start, start + 900);
    expect(section).toContain('<h2 className="heading">');
    expect(section).toContain("BookmarkButton");
    expect(section).toContain("bookmarkOf(p.chapter)");
  });
});
