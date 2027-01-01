// @ts-nocheck
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TITLE_MAX, DESCRIPTION_MIN, DESCRIPTION_HARD_MAX } from "../src/lib/seoMeta";
import { APP_PAGES } from "../server/appPages";
import {
  artworkMatchesFilter,
  filterArtworks,
  galleryHref,
  ordinalCentury,
  packJustified,
  parseGalleryFilter,
  type Artwork
} from "../src/lib/gallery";
import {
  artworkYear,
  centuryFromCategories,
  classifyCategories,
  fallbackLicenseUrl,
  licenseAllowed,
  looksLikeArt,
  parseYear,
  centuryOfYear,
  cleanArtist,
  cleanTitle,
  displayDate
} from "../scripts/gallery/classify.mjs";

function art(partial: Partial<Artwork> & Pick<Artwork, "id" | "title">): Artwork {
  return {
    artist: "Unknown artist",
    date: "",
    year: null,
    century: null,
    license: "Public domain",
    licenseUrl: "https://creativecommons.org/publicdomain/mark/1.0/",
    commonsPage: "https://commons.wikimedia.org/wiki/File:x",
    thumb: "https://example.test/t.jpg",
    image: "https://example.test/i.jpg",
    width: 800,
    height: 600,
    fathers: [],
    event: null,
    traditions: [],
    icon: false,
    ...partial
  };
}

describe("Commons license allow-list", () => {
  it("keeps public domain, CC0, CC BY, and CC BY-SA", () => {
    expect(licenseAllowed("Public domain", "")).toBe(true);
    expect(licenseAllowed("CC0", "https://creativecommons.org/publicdomain/zero/1.0/")).toBe(true);
    expect(licenseAllowed("CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/")).toBe(true);
    expect(licenseAllowed("CC BY-SA 3.0", "https://creativecommons.org/licenses/by-sa/3.0/")).toBe(true);
    expect(licenseAllowed("Creative Commons Attribution-Share Alike 4.0", "")).toBe(true);
  });

  it("refuses NC, ND, fair use, and blank licenses", () => {
    expect(licenseAllowed("CC BY-NC 4.0", "")).toBe(false);
    expect(licenseAllowed("CC BY-ND 3.0", "")).toBe(false);
    expect(licenseAllowed("Fair use", "")).toBe(false);
    expect(licenseAllowed("", "")).toBe(false);
    expect(licenseAllowed("All rights reserved", "")).toBe(false);
  });
});

describe("facet classification from Commons categories", () => {
  it("labels only when the category names support it", () => {
    expect(classifyCategories(["Byzantine icons", "Jesus Christ"])).toEqual({
      traditions: ["orthodox"],
      icon: true
    });
    expect(classifyCategories(["Paintings of the Roman Catholic Church"])).toEqual({
      traditions: ["catholic"],
      icon: false
    });
    expect(classifyCategories(["Lutheran art", "Cranach"])).toEqual({
      traditions: ["protestant"],
      icon: false
    });
    expect(classifyCategories(["Paintings of Augustine of Hippo"])).toEqual({
      traditions: [],
      icon: false
    });
  });

  it("does not treat Western 'iconography' as an Orthodox icon", () => {
    expect(classifyCategories(["Christian iconography", "Baroque paintings"])).toEqual({
      traditions: [],
      icon: false
    });
  });

  it("drops maps and diagrams", () => {
    expect(looksLikeArt("File:Map of Hippo.jpg", ["Maps of Algeria"])).toBe(false);
    expect(looksLikeArt("File:Saint Augustine.jpg", ["Augustine of Hippo in art"])).toBe(true);
    expect(looksLikeArt("File:Besuch der St.Hippolytus Kirche.jpg", [])).toBe(false);
    expect(looksLikeArt("File:Saint Hippolytus Church (Zell am See) 06.jpg", [])).toBe(false);
    expect(looksLikeArt("Relic of Saint Augustine at the Minalin Church, Pampanga", [])).toBe(false);
  });
});

describe("artwork dates", () => {
  it("reads a year and its century, and leaves unknowns empty", () => {
    expect(parseYear("c. 1650")).toBe(1650);
    expect(centuryOfYear(1650)).toBe(17);
    expect(parseYear("15th century")).toBe(1450);
    expect(centuryOfYear(parseYear("15th century"))).toBe(15);
    expect(parseYear("unknown")).toBe(null);
    expect(centuryOfYear(null)).toBe(null);
  });

  it("strips Wikidata machine strings and doubled unknown authors from captions", () => {
    expect(cleanTitle("Daniel in the lions' den. (framed)")).toBe("Daniel in the lions' den.");
    expect(cleanArtist("Unknown author Unknown author")).toBe("Unknown artist");
    expect(cleanArtist("https://wellcomeimages.org/indexplus/image/V0017220.html")).toBe("Unknown artist");
    expect(cleanArtist('Web Gallery of Art : Image Info about artwork wga QS:P11807,"v/valdes/s_jerome"')).toBe(
      "Unknown artist"
    );
    expect(cleanArtist("Gallery: Wellcom")).toBe("Wellcome Collection");
    expect(cleanArtist("This Photo was taken by Wolfgang Moroder . Feel free to use my photos")).toBe("Wolfgang Moroder");
    expect(cleanArtist("This file was donated to Wikimedia Commons as part of a project by the Metropolitan Museum of Art")).toBe(
      "Metropolitan Museum of Art"
    );
    expect(cleanArtist("Jochen Jahnke 19:33, 31. Okt. 2007 (CET)")).toBe("Jochen Jahnke");
    expect(cleanArtist("The original uploader was Irmgard at German Wikipedia")).toBe("Unknown artist");
    expect(cleanArtist("William Whiston (originally uploaded by The Man in Question on en.wikipedia.org )")).toBe(
      "William Whiston"
    );
    expect(displayDate("date QS:P,+1650-00-00T00:00:00Z/7", 1650, 17)).toBe("1650");
    expect(displayDate("c. 1511", 1511, 16)).toBe("c. 1511");
  });

  it("prefers a century named in Commons categories over a photograph's EXIF year", () => {
    expect(centuryFromCategories(["15th-century paintings of Saint Ambrose"])).toBe(15);
    expect(artworkYear(2021, 15)).toBe(null);
    expect(artworkYear(1650, 17)).toBe(1650);
    expect(artworkYear(2021, null)).toBe(null);
    expect(fallbackLicenseUrl("Public domain", "")).toContain("publicdomain/mark");
  });
});

describe("gallery filters", () => {
  const works = [
    art({ id: "a", title: "Augustine", fathers: ["augustine"], century: 17, artist: "Philippe de Champaigne" }),
    art({ id: "n", title: "Nativity", event: "nativity", traditions: ["catholic"], century: 15 }),
    art({ id: "i", title: "Pantocrator", icon: true, traditions: ["orthodox"], century: 6, fathers: ["john_damascus"] }),
    art({ id: "p", title: "Lutheran altar", traditions: ["protestant"], century: 16 })
  ];

  it("parses the dropdown values, including centuries", () => {
    expect(parseGalleryFilter(null)).toBe("all");
    expect(parseGalleryFilter("orthodox")).toBe("orthodox");
    expect(parseGalleryFilter("century-15")).toBe("century-15");
    expect(parseGalleryFilter("nope")).toBe("all");
  });

  it("filters on stored facets rather than guessing", () => {
    expect(works.filter((w) => artworkMatchesFilter(w, "fathers")).map((w) => w.id)).toEqual(["a", "i"]);
    expect(works.filter((w) => artworkMatchesFilter(w, "biblical")).map((w) => w.id)).toEqual(["n"]);
    expect(works.filter((w) => artworkMatchesFilter(w, "icons")).map((w) => w.id)).toEqual(["i"]);
    expect(works.filter((w) => artworkMatchesFilter(w, "protestant")).map((w) => w.id)).toEqual(["p"]);
    expect(works.filter((w) => artworkMatchesFilter(w, "century-15")).map((w) => w.id)).toEqual(["n"]);
  });

  it("searches father names, titles, and artists", () => {
    const names = new Map([["augustine", "Augustine of Hippo"]]);
    expect(filterArtworks(works, { q: "champaigne", fatherNames: names }).map((w) => w.id)).toEqual(["a"]);
    expect(filterArtworks(works, { q: "hippo", fatherNames: names }).map((w) => w.id)).toEqual(["a"]);
    expect(filterArtworks(works, { father: "augustine" }).map((w) => w.id)).toEqual(["a"]);
    expect(filterArtworks(works, { event: "nativity" }).map((w) => w.id)).toEqual(["n"]);
  });

  it("builds gallery links", () => {
    expect(galleryHref()).toBe("/gallery");
    expect(galleryHref({ father: "augustine" })).toBe("/gallery?father=augustine");
    expect(galleryHref({ filter: "icons", q: "basil" })).toBe("/gallery?q=basil&filter=icons");
  });
});

describe("justified rows", () => {
  it("fills the row width from each work's aspect ratio", () => {
    const works = [
      art({ id: "a", title: "a", width: 2000, height: 1000 }),
      art({ id: "b", title: "b", width: 2000, height: 1000 }),
      art({ id: "c", title: "c", width: 2000, height: 1000 })
    ];
    const rows = packJustified(works, 1000, 200, 10);
    expect(rows.length).toBeGreaterThan(0);
    const first = rows[0];
    const total = first.items.reduce((n, item) => n + item.width, 0) + 10 * (first.items.length - 1);
    expect(total).toBeCloseTo(1000, 0);
  });
});

describe("shipped Commons metadata", () => {
  const pack = JSON.parse(readFileSync("public/gallery/artworks.json", "utf8")) as { artworks: Artwork[] };
  const meta = JSON.parse(readFileSync("public/gallery/meta.json", "utf8"));

  it("keeps licenses, Commons links, and remote thumbnails — no image files in the repo", () => {
    expect(pack.artworks.length).toBeGreaterThan(400);
    expect(meta.counts.fathersCovered).toBeGreaterThan(20);
    expect(meta.counts.biblical).toBeGreaterThan(50);
    for (const art of pack.artworks) {
      expect(licenseAllowed(art.license, art.licenseUrl), art.id + " " + art.license).toBe(true);
      expect(art.licenseUrl).toMatch(/^https?:\/\//);
      expect(art.commonsPage).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
      expect(art.thumb).toMatch(/^https:\/\//);
      expect(art.image).toMatch(/^https:\/\//);
      expect(art.century === null || art.century <= 19).toBe(true);
      expect(art.title).not.toMatch(/QS:P/);
      expect(art.artist).not.toMatch(/QS:P|https?:\/\//);
      expect(art.date).not.toMatch(/QS:P|T00:00:00/);
    }
  });
});

describe("gallery page copy", () => {
  it("is a prerendered app page with a short title", () => {
    const page = APP_PAGES.find((p) => p.path === "/gallery");
    expect(page).toBeTruthy();
    expect(page!.title.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(page!.description.length).toBeGreaterThanOrEqual(DESCRIPTION_MIN);
    expect(page!.description.length).toBeLessThanOrEqual(DESCRIPTION_HARD_MAX);
    expect(page!.bodyHtml).toContain("Art gallery");
  });

  it("names centuries the way the dropdown does", () => {
    expect(ordinalCentury(4)).toBe("4th");
    expect(ordinalCentury(21)).toBe("21st");
    expect(ordinalCentury(2)).toBe("2nd");
    expect(ordinalCentury(3)).toBe("3rd");
  });
});
