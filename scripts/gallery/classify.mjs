/**
 * License allow-list and conservative facet labels for Commons files.
 * Used by the fetch script and by tests. Facets are only attached when the
 * file's own categories (or license/date metadata) support them.
 */

export const ALLOWED_LICENSE_RE =
  /^(public domain|pd[- ]?old|pd[- ]?us|cc0|cc[ -]?by\b(?!.*nc)|cc[ -]?by[ -]?sa|creative commons cc0|creative commons attribution(?!.*non)|creative commons attribution[ -]share)/i;

export const BLOCKED_LICENSE_RE = /\b(fair use|all rights reserved|copyrighted|noncommercial|\bnc\b|no derivatives|\bnd\b|unlicensed)\b/i;

const ORTHODOX_RE =
  /\b(eastern orthodox|russian orthodox|greek orthodox|serbian orthodox|romanian orthodox|bulgarian orthodox|georgian orthodox|orthodox church of|byzantine icons?|byzantine mosaics|coptic icons?|orthodox icons?)\b/i;

const CATHOLIC_RE =
  /\b(roman catholic|catholic church|counter-?reformation|society of jesus|\bjesuit|vatican museums?|papal basilica|our lady of the rosary)\b/i;

const PROTESTANT_RE =
  /\b(protestant|lutheran|calvinist|reformed church|anglican church|church of england|methodist|huguenot)\b/i;

const ICON_RE =
  /\b(byzantine icons?|orthodox icons?|coptic icons?|russian icons?|greek icons?|serbian icons?|iconostasis|icons of [a-z]|hodegetria|pantocrator|theotokos)\b/i;

const NOT_ART_RE =
  /\b(map of|coat of arms|signature of|logo of|diagram of|qr code|location map|family tree|stamp of|banknote|relic of|besuch der|stadtpfarrkirche|pfarrkirche|saint [a-z .]+ church \()\b/i;

/**
 * True when Commons reports a public-domain or CC BY / CC BY-SA / CC0 license.
 * NC, ND, fair use, and unknown licenses are refused.
 */
export function licenseAllowed(license, licenseUrl) {
  const text = [license, licenseUrl].filter(Boolean).join(" ");
  if (!text.trim()) return false;
  if (BLOCKED_LICENSE_RE.test(text)) return false;
  if (/\bcc0\b|publicdomain|public domain/i.test(text)) return true;
  // CC BY-SA before CC BY, so "CC BY-SA 4.0" is not mistaken for a bare BY with extras.
  if (/\bcc[ -]?by[ -]?sa\b/i.test(text)) return true;
  if (/\bcc[ -]?by\b/i.test(text) && !/\bnc\b|\bnd\b|noncommercial|no.?deriv/i.test(text)) return true;
  return ALLOWED_LICENSE_RE.test(text);
}

/** Year of an artwork from Commons DateTime / date strings. Null if not a real year. */
export function parseYear(raw) {
  const text = String(raw || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .trim();
  if (!text) return null;
  const century = text.match(/\b(\d{1,2})(?:st|nd|rd|th)\s+century\b/i);
  if (century) {
    const n = Number(century[1]);
    if (n >= 1 && n <= 19) return n * 100 - 50;
  }
  const year = text.match(/\b((?:1[0-9]{3}|20[0-2][0-9])|0?\d{3})\b/);
  if (!year) return null;
  const n = Number(year[1]);
  if (n < 100 || n > 2027) return null;
  return n;
}

export function centuryOfYear(year) {
  if (year == null || !Number.isFinite(year) || year < 1) return null;
  return Math.ceil(year / 100);
}

/** Century named in Commons categories ("15th-century paintings of …"). */
export function centuryFromCategories(categories) {
  for (const c of categories || []) {
    const m = String(c).match(/\b(\d{1,2})(?:st|nd|rd|th)[ -]century\b/i);
    if (!m) continue;
    const n = Number(m[1]);
    if (n >= 1 && n <= 19) return n;
  }
  return null;
}

/** Photo/upload years are not the painting's date. Keep only pre-photographic years. */
export function artworkYear(year, categoryCentury) {
  if (categoryCentury) return year && year < 1900 ? year : null;
  if (year && year < 1900) return year;
  return null;
}

export function fallbackLicenseUrl(license, licenseUrl) {
  if (licenseUrl) return licenseUrl;
  if (/cc0/i.test(license || "")) return "https://creativecommons.org/publicdomain/zero/1.0/";
  if (/public domain/i.test(license || "")) return "https://creativecommons.org/publicdomain/mark/1.0/";
  return "";
}

/**
 * Tradition and icon facets from Commons category titles only.
 * A file with no matching category is left unclassified rather than guessed.
 */
export function classifyCategories(categories) {
  const blob = (categories || []).join(" · ");
  const traditions = [];
  if (ORTHODOX_RE.test(blob)) traditions.push("orthodox");
  if (CATHOLIC_RE.test(blob)) traditions.push("catholic");
  if (PROTESTANT_RE.test(blob)) traditions.push("protestant");
  const icon = ICON_RE.test(blob) || (categories || []).some((c) => /^icons of /i.test(c) || /^icon of /i.test(c));
  return { traditions, icon };
}

export function looksLikeArt(title, categories) {
  const blob = [title, ...(categories || [])].join(" ");
  if (NOT_ART_RE.test(blob)) return false;
  if (/\.(svg|pdf|djvu|webm|ogv|wav|mp3|midi)$/i.test(title)) return false;
  return true;
}

export function htmlText(value) {
  return cleanWikidataNoise(
    String(value || "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  );
}

/** Strip Wikidata machine strings, URLs, and doubled "Unknown author" from Commons metadata. */
export function cleanWikidataNoise(value) {
  return String(value || "")
    .replace(/\b(?:date|title|label|wga)?\s*QS:P\S*/gi, " ")
    .replace(/QS:P[^\s]*/g, " ")
    .replace(/Web Gallery of Art\b[^|]{0,80}/gi, " ")
    .replace(/\bImage Info about artwork\b/gi, " ")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\bUnknown author(?:\s+Unknown author)+\b/gi, "Unknown artist")
    .replace(/\bUnknown author\b/gi, "Unknown artist")
    .replace(/(\d+)\s+(st|nd|rd|th)\b/gi, "$1$2")
    .replace(/^[:;,.|-]+|[:;,.|-]+$/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function cleanTitle(value) {
  const text = cleanWikidataNoise(value).replace(/\s*\((?:framed|unframed)\)\s*$/i, "");
  return text.slice(0, 160) || "Untitled";
}

export function cleanArtist(value) {
  let text = cleanWikidataNoise(value);
  const taken = text.match(/^This Photo was taken by ([^.]+)/i);
  if (taken) text = taken[1].trim();
  if (/donated to Wikimedia Commons/i.test(text) && /Metropolitan Museum of Art/i.test(text)) {
    text = "Metropolitan Museum of Art";
  }
  text = text
    .replace(/\s*\(originally uploaded by [^)]+\)/gi, " ")
    .replace(/\s*on [a-z]{2,3}\.wikipedia(?:\.org)?\b.*/i, " ")
    .replace(/\s*\d{1,2}:\d{2},\s*\d{1,2}\.?\s*\w+\.?\s*\d{4}\s*\([^)]+\)/g, " ")
    .replace(/^Utilizator:/i, "")
    .replace(/\sat [a-z]{2,3}\.wikipedia$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (/^Gallery:\s*Wellcom/i.test(text)) text = "Wellcome Collection";
  if (
    !text ||
    /^https?:/i.test(text) ||
    /^unknown(\s+artist)?$/i.test(text) ||
    /^Feel free to use/i.test(text) ||
    /^This (file|photo|image)\b/i.test(text) ||
    /original(?:ly)? upload/i.test(text) ||
    /^unnamed\b/i.test(text) ||
    /Yorck Project/i.test(text)
  ) {
    return "Unknown artist";
  }
  const mid = Math.floor(text.length / 2);
  if (text.length % 2 === 1 && text[mid] === " " && text.slice(0, mid) === text.slice(mid + 1)) {
    text = text.slice(0, mid);
  }
  if (text.length > 80) {
    const cut = text.slice(0, 80);
    const sp = cut.lastIndexOf(" ");
    text = (sp > 40 ? cut.slice(0, sp) : cut).replace(/[.,;:]+$/, "");
  }
  return text;
}

export function displayDate(raw, year, century) {
  const text = cleanWikidataNoise(raw);
  if (text && !/QS:P|T\d{2}:\d{2}:\d{2}/i.test(text) && text.length <= 48) return text;
  if (year) return String(year);
  if (century) {
    const n = Number(century);
    const s = n % 100;
    const suffix = s >= 11 && s <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th";
    return n + suffix + " century";
  }
  return "";
}
