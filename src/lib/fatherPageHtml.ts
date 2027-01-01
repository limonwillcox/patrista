/** Crawlable Fathers index and profile markup. The React page mirrors this. */

import type { Author, Catalog } from "../../server/types";
import { attributionLabel, authorLine, type Authorship } from "../../server/workMeta";
import { readLinks, type HistoryEra } from "../../server/churchHistory";
import { centuryBlocks } from "./centuries";
import { escapeHtml, workPublicPath } from "./fatherPaths";
import { FRAGMENTS_SECTION_ID, fatherEntry, fatherSections, type FatherSection } from "./fathersDirectory";
import { HERO_SIZES, TILE_SIZES, fatherImageFrom, type FatherImage, type FatherImageCredit, type FatherImageMap } from "./fatherImages";
import { adDates } from "./adDates";
import { answerFirstBio, fatherProfilePath } from "./fatherPageMeta";
import { shelfGroups } from "./shelfGroups";


export function eagerFatherIds(sections: FatherSection[], count = 4): Set<string> {
  const ids: string[] = [];
  for (const section of sections) {
    for (const father of section.fathers) {
      ids.push(father.id);
      if (ids.length >= count) return new Set(ids);
    }
  }
  return new Set(ids);
}

export function portraitImgHtml(image: FatherImage, variant: "tile" | "hero", eager: boolean): string {
  const spec = variant === "tile" ? image.tile : image.hero;
  const className = variant === "tile" ? "fathers-portrait" : "fathers-hero-photo";
  const sizes = variant === "tile" ? TILE_SIZES : HERO_SIZES;
  const loading = eager ? ' loading="eager" fetchpriority="high"' : ' loading="lazy"';
  return (
    '<img class="' +
    className +
    '" alt="' +
    escapeHtml(image.alt) +
    '" src="' +
    escapeHtml(spec.src) +
    '" srcset="' +
    escapeHtml(spec.srcset) +
    '" sizes="' +
    sizes +
    '" width="' +
    spec.width +
    '" height="' +
    spec.height +
    '" decoding="async"' +
    loading +
    " />"
  );
}

export function creditHtml(credit: FatherImageCredit | null, className: string): string {
  if (!credit || !credit.attributionRequired) return "";
  const artist = escapeHtml(credit.artist || "Unknown artist");
  const license = credit.licenseUrl
    ? '<a href="' + escapeHtml(credit.licenseUrl) + '">' + escapeHtml(credit.license || "license") + "</a>"
    : escapeHtml(credit.license || "license");
  const via = credit.source
    ? '<a href="' + escapeHtml(credit.source) + '">Wikimedia Commons</a>'
    : "Wikimedia Commons";
  return '<p class="' + className + '">Image: ' + artist + ", " + license + ", via " + via + ".</p>";
}

function factsHtml(dates: string, office: string, region: string): string {
  const rows: [string, string][] = [];
  if (dates) rows.push(["Dates", dates]);
  if (office) rows.push(["Role", office]);
  if (region) rows.push(["Region", region]);
  if (!rows.length) return "";
  return (
    '<dl class="fathers-facts">' +
    rows
      .map(
        ([label, value]) =>
          "<div><dt>" + escapeHtml(label) + "</dt><dd>" + escapeHtml(value) + "</dd></div>"
      )
      .join("") +
    "</dl>"
  );
}

/** A century's events, for the static Fathers page: the crawlable text of the church history timeline. */
function eventsHtml(events: HistoryEra[], catalog: Catalog | null): string {
  if (!events.length) return "";
  const items = events
    .map((era) => {
      const date = era.datetime
        ? '<time datetime="' + escapeHtml(era.datetime) + '">' + escapeHtml(era.display) + "</time>"
        : escapeHtml(era.display);
      const links = readLinks(catalog, era)
        .map((l) => '<a href="' + escapeHtml(l.href) + '">' + escapeHtml(l.name) + "</a>")
        .join(", ");
      return (
        '<li class="fx-event" id="' + escapeHtml(era.id) + '">' +
        '<p class="fx-event-date">' + date + "</p>" +
        '<h4 class="fx-event-title">' + escapeHtml(era.title) + "</h4>" +
        '<p class="fx-event-body">' + escapeHtml(era.body) + "</p>" +
        (era.refs && era.refs.length ? '<p class="fx-event-refs">' + escapeHtml(era.refs.join(" · ")) + "</p>" : "") +
        (links ? '<p class="fx-event-read"><span>Read</span> ' + links + "</p>" : "") +
        "</li>"
      );
    })
    .join("\n");
  const count = events.length + (events.length === 1 ? " event" : " events");
  return (
    '<details class="fx-events"><summary class="fx-events-title">What happened <span>' +
    count +
    '</span></summary><ol class="fx-events-list">' +
    items +
    "</ol></details>"
  );
}

export function renderFathersIndexBody(authors: Author[], images: FatherImageMap, catalog: Catalog | null = null): string {
  const sections = centuryBlocks(authors);
  const eager = eagerFatherIds(sections);
  const blocks = sections.map((section) => {
    const heading =
      '<section class="fathers-section" aria-labelledby="' +
      escapeHtml(section.id) +
      '"><div class="fathers-section-inner">' +
      '<h2 id="' +
      escapeHtml(section.id) +
      '" class="fathers-century">' +
      escapeHtml(section.title) +
      "</h2>";
    if (section.id === FRAGMENTS_SECTION_ID) {
      // The fragment writers are a plain list of names: no portrait tiles.
      const rows = section.fathers
        .map(
          (father) =>
            '<li><a class="fathers-list-link" href="' +
            escapeHtml(fatherProfilePath(father.id)) +
            '"><span class="fathers-list-name">' +
            escapeHtml(father.name) +
            '</span> <span class="fathers-list-meta">' +
            escapeHtml([father.office, father.dates].filter(Boolean).join(" · ")) +
            "</span></a></li>"
        )
        .join("\n");
      return heading + '<ul class="fathers-list">' + rows + "</ul></div></section>";
    }
    const cards = section.fathers
      .map((father) => {
        const image = fatherImageFrom(images, father.id);
        const portrait = image
          ? portraitImgHtml(image, "tile", eager.has(father.id))
          : "";
        // No licence line under a tile: the credit is on the Father's own page.
        return (
          '<li class="fathers-card">' +
          '<a class="fathers-card-link" href="' +
          escapeHtml(fatherProfilePath(father.id)) +
          '">' +
          portrait +
          '<h3 class="fathers-name">' +
          escapeHtml(father.name) +
          "</h3>" +
          '<p class="fathers-office">' +
          escapeHtml(father.office) +
          "</p></a>" +
          "</li>"
        );
      })
      .join("\n");
    return (
      heading +
      (cards ? '<ul class="fathers-grid">' + cards + "</ul>" : "") +
      eventsHtml(section.events, catalog) +
      "</div></section>"
    );
  });
  return [
    '<div class="fathers-page">',
    '<h1 class="fathers-sr">Fathers</h1>',
    blocks.join("\n"),
    '<p class="fathers-credit">Portraits from <a href="https://commons.wikimedia.org/">Wikimedia Commons</a>. <a href="/gallery">Art gallery</a>.</p>',
    "</div>"
  ].join("\n");
}

export function renderFatherProfileBody(
  author: Author,
  works: { id: string; title: string; authorship?: Authorship; attribution?: string }[],
  images: FatherImageMap
): string {
  const entry = fatherEntry(author);
  const bio = answerFirstBio(entry.paragraphs);
  const image = fatherImageFrom(images, author.id);
  const portrait = image ? portraitImgHtml(image, "hero", true) : "";
  // The credit goes at the foot of the page, not over the portrait.
  const credit = creditHtml(image?.credit ?? null, "fathers-credit");
  // Same shelves as the bookcase: key works first, then one list per kind of writing.
  const writings = shelfGroups(works)
    .map(
      (group) =>
        "<h3>" +
        escapeHtml(group.label) +
        '</h3><ul class="fathers-writings">' +
        group.works
          .map((work) => {
            // A work the Father did not (certainly) write says so beside its title.
            const label = attributionLabel(work, author);
            const line = authorLine(work, author);
            const note = label
              ? ' <span class="fathers-attribution"><strong>' +
                escapeHtml(label) +
                "</strong>" +
                (line !== author.name ? " · " + escapeHtml(line) : "") +
                "</span>"
              : line !== author.name
                ? ' <span class="fathers-attribution">' + escapeHtml(line) + "</span>"
                : "";
            return (
              '<li><a href="' +
              escapeHtml(workPublicPath(author.id, work.id)) +
              '">' +
              escapeHtml(work.title) +
              "</a>" +
              note +
              "</li>"
            );
          })
          .join("\n") +
        "</ul>"
    )
    .join("\n");
  const rest = bio.rest.map((paragraph) => "<p>" + escapeHtml(paragraph) + "</p>").join("\n");
  return [
    '<div class="fathers-page fathers-page--profile">',
    '<header class="fathers-hero"><div class="fathers-hero-inner">',
    '<div class="fathers-hero-photo-wrap">' + portrait + "</div>",
    '<div class="fathers-hero-copy">',
    '<p class="fathers-back"><a href="/fathers/">Fathers</a></p>',
    "<h1>" + escapeHtml(entry.name) + "</h1>",
    '<p class="fathers-hero-office">' + escapeHtml(entry.office) + "</p>",
    bio.lede ? '<p class="fathers-lede">' + escapeHtml(bio.lede) + "</p>" : "",
    factsHtml(adDates(entry.dates), entry.office, entry.region),
    "</div></div></header>",
    '<article class="fathers-bio"><div class="fathers-bio-col">',
    rest,
    writings
      ? '<h2 class="fathers-writings-title">Writings</h2>' + writings
      : "",
    '<p class="fathers-art-more"><a href="/gallery?father=' +
      encodeURIComponent(author.id) +
      '">See ' +
      escapeHtml(entry.name) +
      " in the art gallery</a></p>",
    "</div></article>",
    credit,
    "</div>"
  ]
    .filter(Boolean)
    .join("\n");
}
