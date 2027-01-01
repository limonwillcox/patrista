/**
 * Collect freely licensed church-history art from Wikimedia Commons.
 *
 * For each Church Father in the catalog (matched by author id) and each biblical
 * event in events.mjs, search Commons art categories and keep public-domain /
 * CC0 / CC BY / CC BY-SA files. Images stay on Commons; the site loads thumbnails.
 *
 *   pnpm gallery:fetch
 *   node scripts/gallery/fetch-commons.mjs --per-father=20 --per-event=12
 *
 * Cache: data/gallery/cache/ (gitignored). Re-running skips unchanged API calls.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  artworkYear,
  centuryFromCategories,
  centuryOfYear,
  classifyCategories,
  fallbackLicenseUrl,
  htmlText,
  licenseAllowed,
  looksLikeArt,
  parseYear,
  cleanTitle,
  cleanArtist,
  displayDate
} from "./classify.mjs";
import { BIBLICAL_EVENTS, SKIP_AUTHOR_IDS } from "./events.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CACHE_DIR = join(ROOT, "data", "gallery", "cache");
const OUT_ARTWORKS = join(ROOT, "public", "gallery", "artworks.json");
const OUT_META = join(ROOT, "public", "gallery", "meta.json");
const SAME_AS = join(ROOT, "src", "data", "fatherSameAs.json");
const UA = "PatristaGallery/1.0 (https://patrista.com; church-history art collection)";

const COMMONS = "https://commons.wikimedia.org/w/api.php";
const WIKIDATA = "https://www.wikidata.org/w/api.php";
const ENWIKI = "https://en.wikipedia.org/w/api.php";

const MAX_PER_FATHER = Number(flag("per-father", 28));
const MAX_PER_EVENT = Number(flag("per-event", 18));
const MIN_WIDTH = 320;
const THUMB = 480;
const LARGE = 1280;
const DELAY_MS = 220;

const ART_CAT_RE = /\b(paintings|painting|icons|icon|fresco|frescos|frescoes|mosaic|mosaics|in art|portraits|sculptures|engravings|drawings|by medium|stained glass)\b/i;
const SKIP_CAT_RE = /\b(churches|church of|relics|things named|hymn|rite|symbols of|canonica|monument to|chapel|baptistery)\b/i;

function flag(name, fallback) {
  const hit = process.argv.find((a) => a.startsWith("--" + name + "="));
  return hit ? hit.slice(name.length + 3) : fallback;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function cachePath(url) {
  return join(CACHE_DIR, createHash("sha1").update(url).digest("hex") + ".json");
}

async function getJson(url, { optional } = {}) {
  const file = cachePath(url);
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  let lastErr;
  for (let attempt = 0; attempt < 5; attempt++) {
    await sleep(attempt ? Math.min(12000, 1500 * 2 ** attempt) : DELAY_MS);
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
      if (res.status === 429) {
        lastErr = new Error("429 " + url);
        continue;
      }
      if (!res.ok) {
        lastErr = new Error(res.status + " " + url);
        if (optional && (res.status === 404 || res.status === 400)) return null;
        continue;
      }
      const json = await res.json();
      mkdirSync(CACHE_DIR, { recursive: true });
      writeFileSync(file, JSON.stringify(json));
      return json;
    } catch (err) {
      lastErr = err;
    }
  }
  if (optional) {
    console.warn("[gallery] skip " + (lastErr?.message || url));
    return null;
  }
  throw lastErr;
}

function api(origin, params) {
  const q = new URLSearchParams({ format: "json", ...params });
  return origin + "?" + q.toString();
}

function loadAuthors() {
  const text = readFileSync(join(ROOT, "server", "englishWorks.ts"), "utf8");
  const start = text.indexOf("const AUTHOR_META");
  const brace = text.indexOf("{", start);
  let depth = 0;
  let end = brace;
  for (let i = brace; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}") {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  const block = text.slice(brace, end + 1);
  const authors = [];
  for (const match of block.matchAll(/^\s{2}([a-z0-9_]+):\s*\{[\s\S]*?name:\s*"([^"]+)"/gm)) {
    authors.push({ id: match[1], name: match[2] });
  }
  return authors.filter((a) => !SKIP_AUTHOR_IDS.has(a.id));
}

function qidFromSameAs(urls) {
  for (const url of urls || []) {
    const m = String(url).match(/wikidata\.org\/wiki\/(Q\d+)/i);
    if (m) return m[1];
  }
  return null;
}

function wikiTitleFromSameAs(urls) {
  for (const url of urls || []) {
    const m = String(url).match(/en\.wikipedia\.org\/wiki\/([^#?]+)/i);
    if (m) return decodeURIComponent(m[1].replace(/_/g, " "));
  }
  return null;
}

function followTitle(json, title) {
  let current = title;
  for (const n of json.query?.normalized || []) if (n.from === current) current = n.to;
  for (const n of json.query?.redirects || []) if (n.from === current) current = n.to;
  return current;
}

async function wikiPage(title) {
  const json = await getJson(
    api(ENWIKI, {
      action: "query",
      prop: "pageprops|description",
      ppprop: "wikibase_item",
      redirects: "1",
      titles: title
    })
  );
  if (!json) return null;
  const resolved = followTitle(json, title);
  const page = Object.values(json.query?.pages || {}).find((p) => p.title === resolved && !p.missing);
  if (!page?.pageprops?.wikibase_item) return null;
  return { title: page.title, qid: page.pageprops.wikibase_item, description: page.description || "" };
}

async function searchWikiTitle(name) {
  const json = await getJson(api(ENWIKI, { action: "opensearch", search: name, limit: "3" }));
  return json?.[1] || [];
}

function claimIds(entity, prop) {
  const claims = entity?.claims?.[prop] || [];
  const ids = [];
  for (const claim of claims) {
    const value = claim?.mainsnak?.datavalue?.value;
    if (value && typeof value.id === "string") ids.push(value.id);
  }
  return ids;
}

function claimString(entity, prop) {
  const claims = entity?.claims?.[prop] || [];
  const values = [];
  for (const claim of claims) {
    const v = claim?.mainsnak?.datavalue?.value;
    if (typeof v === "string") values.push(v);
    else if (v && typeof v.text === "string") values.push(v.text);
  }
  return values;
}

function isHuman(entity) {
  const types = claimIds(entity, "P31");
  return types.includes("Q5");
}

async function wikidataEntities(ids) {
  const out = {};
  const unique = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 40) {
    const slice = unique.slice(i, i + 40);
    const json = await getJson(
      api(WIKIDATA, {
        action: "wbgetentities",
        ids: slice.join("|"),
        props: "claims|labels|sitelinks",
        languages: "en",
        sitefilter: "enwiki|commonswiki"
      })
    );
    Object.assign(out, json.entities || {});
  }
  return out;
}

async function resolvePerson(name, hinted) {
  const tries = [];
  if (hinted.wikiTitle) tries.push(hinted.wikiTitle);
  tries.push(name);
  if (!/^saint\s/i.test(name)) tries.push("Saint " + name);
  for (const title of [...new Set(tries)]) {
    const page = await wikiPage(title);
    if (page) return page;
  }
  for (const found of await searchWikiTitle(name)) {
    const page = await wikiPage(found);
    if (page) return page;
  }
  return null;
}

async function resolveFathers(authors) {
  const sameAs = existsSync(SAME_AS) ? JSON.parse(readFileSync(SAME_AS, "utf8")) : {};
  const resolved = [];
  for (const a of authors) {
    const urls = sameAs[a.id] || [];
    let qid = qidFromSameAs(urls);
    let wikiTitle = wikiTitleFromSameAs(urls);
    if (!qid || !wikiTitle) {
      const page = await resolvePerson(a.name, { wikiTitle });
      if (page) {
        qid = qid || page.qid;
        wikiTitle = wikiTitle || page.title;
      }
    }
    resolved.push({ ...a, qid, wikiTitle, commonsCategory: null });
  }
  const entities = await wikidataEntities(resolved.map((a) => a.qid));
  for (const a of resolved) {
    const entity = a.qid ? entities[a.qid] : null;
    if (entity && !isHuman(entity)) {
      console.log("[gallery] " + a.id + " Wikidata " + a.qid + " is not a person; skipping id");
      a.qid = null;
      continue;
    }
    const commons = entity?.sitelinks?.commonswiki?.title;
    a.commonsCategory = claimString(entity, "P373")[0] || (commons ? commons.replace(/^Category:/, "") : null);
    if (!a.wikiTitle && entity?.sitelinks?.enwiki?.title) a.wikiTitle = entity.sitelinks.enwiki.title.replace(/_/g, " ");
  }
  return resolved;
}

async function categoryFiles(category, limit) {
  const titles = [];
  let cmcontinue = "";
  while (titles.length < limit) {
    const params = {
      action: "query",
      list: "categorymembers",
      cmtitle: "Category:" + category,
      cmtype: "file",
      cmlimit: String(Math.min(50, limit - titles.length))
    };
    if (cmcontinue) params.cmcontinue = cmcontinue;
    const json = await getJson(api(COMMONS, params), { optional: true });
    if (!json) break;
    const members = json.query?.categorymembers || [];
    for (const m of members) if (m.title) titles.push(m.title);
    cmcontinue = json.continue?.cmcontinue;
    if (!cmcontinue || !members.length) break;
  }
  return titles;
}

async function categorySubcats(category, limit = 40) {
  const json = await getJson(
    api(COMMONS, {
      action: "query",
      list: "categorymembers",
      cmtitle: "Category:" + category,
      cmtype: "subcat",
      cmlimit: String(limit)
    }),
    { optional: true }
  );
  return (json?.query?.categorymembers || []).map((m) => String(m.title || "").replace(/^Category:/, ""));
}

async function searchCategories(query, limit = 8) {
  const json = await getJson(
    api(COMMONS, {
      action: "query",
      list: "search",
      srnamespace: "14",
      srsearch: query,
      srlimit: String(limit)
    }),
    { optional: true }
  );
  return (json?.query?.search || []).map((h) => String(h.title || "").replace(/^Category:/, ""));
}

async function searchFiles(query, limit = 30) {
  const json = await getJson(
    api(COMMONS, {
      action: "query",
      list: "search",
      srnamespace: "6",
      srsearch: query,
      srlimit: String(Math.min(50, limit))
    }),
    { optional: true }
  );
  return (json?.query?.search || []).map((h) => h.title);
}

function artCategoriesFrom(names, home) {
  const keep = [];
  const seen = new Set();
  for (const name of names) {
    const key = name.trim();
    if (!key || seen.has(key.toLowerCase())) continue;
    if (SKIP_CAT_RE.test(key) && !ART_CAT_RE.test(key)) continue;
    const isHome = home && key.toLowerCase() === home.toLowerCase();
    if (!isHome && !ART_CAT_RE.test(key) && !/^paintings of /i.test(key) && !/^icons of /i.test(key)) continue;
    seen.add(key.toLowerCase());
    keep.push(key);
  }
  return keep;
}

async function fileDetails(titles) {
  const byTitle = new Map();
  const unique = [...new Set(titles)];
  for (let i = 0; i < unique.length; i += 40) {
    const slice = unique.slice(i, i + 40);
    const json = await getJson(
      api(COMMONS, {
        action: "query",
        prop: "imageinfo|categories",
        cllimit: "40",
        clshow: "!hidden",
        iiprop: "url|size|mime|extmetadata",
        iiurlwidth: String(THUMB),
        titles: slice.join("|")
      }),
      { optional: true }
    );
    if (!json) continue;
    for (const page of Object.values(json.query?.pages || {})) {
      const info = (page.imageinfo || [])[0];
      if (!info) continue;
      const categories = (page.categories || []).map((c) => String(c.title || "").replace(/^Category:/, ""));
      const license = htmlText(info.extmetadata?.LicenseShortName?.value || info.extmetadata?.License?.value || "");
      const licenseUrl = htmlText(info.extmetadata?.LicenseUrl?.value || "");
      const artist = htmlText(info.extmetadata?.Artist?.value || info.extmetadata?.Credit?.value || "");
      const date = htmlText(info.extmetadata?.DateTimeOriginal?.value || info.extmetadata?.DateTime?.value || "");
      const desc = htmlText(info.extmetadata?.ObjectName?.value || info.extmetadata?.ImageDescription?.value || "");
      const thumb = info.thumburl || info.url;
      const large = thumbUrlAt(info, LARGE) || info.url;
      byTitle.set(page.title, {
        title: page.title,
        pageid: page.pageid,
        mime: info.mime || "",
        width: info.width || 0,
        height: info.height || 0,
        url: info.url,
        thumb,
        large,
        license,
        licenseUrl,
        artist,
        date,
        desc,
        categories
      });
    }
  }
  return byTitle;
}

function thumbUrlAt(info, width) {
  if (!info.thumburl) return info.url;
  if ((info.width || 0) <= width) return info.url;
  return info.thumburl.replace(/\/\d+px-/, "/" + width + "px-");
}

function fileId(title) {
  return title.replace(/^File:/i, "").replace(/\s/g, "_");
}

function commonsPage(title) {
  return "https://commons.wikimedia.org/wiki/" + encodeURIComponent(title).replace(/%3A/g, ":");
}

function scoreFile(file, { related }) {
  let n = 0;
  if (related) n += 8;
  if ((file.categories || []).some((c) => ART_CAT_RE.test(c))) n += 4;
  if (file.artist) n += 2;
  if (file.width >= 800) n += 2;
  if (file.width >= 1400) n += 1;
  if (file.mime === "image/jpeg" || file.mime === "image/png") n += 1;
  if (/\b(map|signature|coa|coat of arms|logo|diagram|church of)\b/i.test(file.title)) n -= 8;
  return n;
}

function relatedToSubject(file, needles) {
  const blob = [file.title, file.desc, ...(file.categories || [])].join(" ").toLowerCase();
  return needles.some((n) => n && blob.includes(n.toLowerCase()));
}

function cleanMediaUrl(url) {
  if (!url) return "";
  try {
    const u = new URL(url);
    u.search = "";
    return u.toString();
  } catch {
    return url;
  }
}

function toArtwork(file, extra) {
  const catCentury = centuryFromCategories(file.categories);
  const parsed = parseYear(file.date) || parseYear(file.desc) || parseYear(file.title);
  const year = artworkYear(parsed, catCentury);
  const century = catCentury || centuryOfYear(year);
  const facets = classifyCategories(file.categories);
  const title = cleanTitle(file.desc || file.title.replace(/^File:/i, "").replace(/_/g, " ").replace(/\.[a-z0-9]+$/i, ""));
  const date = displayDate(file.date, year, century);
  return {
    id: fileId(file.title),
    title,
    artist: cleanArtist(file.artist),
    date,
    year,
    century,
    license: file.license,
    licenseUrl: fallbackLicenseUrl(file.license, file.licenseUrl),
    commonsPage: commonsPage(file.title),
    thumb: cleanMediaUrl(file.thumb),
    image: cleanMediaUrl(file.large),
    width: file.width,
    height: file.height,
    fathers: extra.fathers || [],
    event: extra.event || null,
    traditions: facets.traditions,
    icon: facets.icon
  };
}

function keepFile(file) {
  if (!file) return false;
  if (!/^image\/(jpeg|png|webp|tiff|gif)$/i.test(file.mime)) return false;
  if (file.width < MIN_WIDTH || file.height < 240) return false;
  if (!licenseAllowed(file.license, file.licenseUrl)) return false;
  if (!looksLikeArt(file.title, file.categories)) return false;
  return true;
}

function mergeArtwork(a, b) {
  const fathers = [...new Set([...(a.fathers || []), ...(b.fathers || [])])];
  const traditions = [...new Set([...(a.traditions || []), ...(b.traditions || [])])];
  return {
    ...a,
    fathers,
    event: a.event || b.event,
    traditions,
    icon: Boolean(a.icon || b.icon)
  };
}

function needlesFor(father) {
  const bits = [father.name, father.wikiTitle, father.commonsCategory]
    .filter(Boolean)
    .flatMap((s) => [s, s.replace(/^Saint\s+/i, "")]);
  return [...new Set(bits.map((s) => s.trim()).filter((s) => s.length > 3))];
}

async function collectForSubject(fileTitles, cap, tag, needles) {
  const unique = [...new Set(fileTitles)];
  const details = await fileDetails(unique);
  const kept = [];
  for (const file of details.values()) {
    if (!keepFile(file)) continue;
    const related = relatedToSubject(file, needles);
    if (needles.length && !related) continue;
    kept.push({ file, score: scoreFile(file, { related }) });
  }
  kept.sort((a, b) => b.score - a.score || b.file.width - a.file.width);
  return kept.slice(0, cap).map((row) => toArtwork(row.file, tag));
}

async function collectFather(father) {
  const home = father.commonsCategory || father.wikiTitle || father.name;
  const catQueries = [
    '"' + home + '" paintings',
    '"' + home + '" icons',
    "Paintings of " + home,
    "Icons of " + home
  ];
  const found = new Set();
  if (father.commonsCategory) found.add(father.commonsCategory);
  for (const q of catQueries) {
    for (const c of await searchCategories(q, 6)) found.add(c);
  }
  if (father.commonsCategory) {
    for (const c of await categorySubcats(father.commonsCategory, 30)) found.add(c);
  }
  const artCats = artCategoriesFrom([...found], father.commonsCategory).slice(0, 8);
  const titles = new Set();
  for (const cat of artCats) {
    for (const t of await categoryFiles(cat, 70)) titles.add(t);
    if (titles.size >= 140) break;
  }
  if (titles.size < 8) {
    const q = '"' + (father.wikiTitle || father.name) + '" painting';
    for (const t of await searchFiles(q, 25)) titles.add(t);
  }
  if (father.qid) {
    for (const t of await searchFiles("haswbstatement:P180=" + father.qid, 25)) titles.add(t);
  }
  const artworks = await collectForSubject([...titles], MAX_PER_FATHER, { fathers: [father.id], event: null }, needlesFor(father));
  console.log("[gallery] " + father.id + " — " + artworks.length + " works (" + titles.size + " candidates, q=" + (father.qid || "none") + ", cat=" + (father.commonsCategory || "none") + ")");
  return artworks;
}

async function collectEvent(event) {
  const titles = new Set();
  for (const cat of event.categories) {
    for (const t of await categoryFiles(cat, 60)) titles.add(t);
    for (const c of await searchCategories('"' + cat + '"', 4)) {
      if (ART_CAT_RE.test(c) || c.toLowerCase() === cat.toLowerCase()) {
        for (const t of await categoryFiles(c, 40)) titles.add(t);
      }
    }
  }
  if (event.qid) {
    for (const t of await searchFiles("haswbstatement:P180=" + event.qid, 20)) titles.add(t);
  }
  const needles = [event.label, ...event.categories];
  const artworks = await collectForSubject([...titles], MAX_PER_EVENT, { fathers: [], event: event.id }, needles);
  console.log("[gallery] event " + event.id + " — " + artworks.length + " works");
  return artworks;
}

function buildMeta(artworks, authors) {
  const byFather = new Map();
  const byEvent = new Map();
  const centuries = {};
  let orthodox = 0;
  let catholic = 0;
  let protestant = 0;
  let icons = 0;
  let fatherWorks = 0;
  let biblical = 0;
  for (const a of artworks) {
    if (a.fathers.length) fatherWorks++;
    if (a.event) biblical++;
    if (a.icon) icons++;
    if (a.traditions.includes("orthodox")) orthodox++;
    if (a.traditions.includes("catholic")) catholic++;
    if (a.traditions.includes("protestant")) protestant++;
    if (a.century) centuries[a.century] = (centuries[a.century] || 0) + 1;
    for (const id of a.fathers) {
      const list = byFather.get(id) || [];
      list.push(a);
      byFather.set(id, list);
    }
    if (a.event) {
      const list = byEvent.get(a.event) || [];
      list.push(a);
      byEvent.set(a.event, list);
    }
  }
  const nameOf = new Map(authors.map((a) => [a.id, a.name]));
  const fathers = [...byFather.entries()]
    .map(([id, list]) => ({
      id,
      name: nameOf.get(id) || id,
      count: list.length,
      previews: list.slice(0, 6).map((a) => ({ id: a.id, thumb: a.thumb, title: a.title }))
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const events = BIBLICAL_EVENTS.filter((e) => byEvent.has(e.id)).map((e) => ({
    id: e.id,
    label: e.label,
    count: byEvent.get(e.id).length
  }));
  return {
    generated: new Date().toISOString(),
    source: "Wikimedia Commons",
    counts: {
      artworks: artworks.length,
      fathersCovered: fathers.length,
      fathers: fatherWorks,
      biblical,
      orthodox,
      catholic,
      protestant,
      icons,
      centuries
    },
    fathers,
    events
  };
}

function polishExisting() {
  const authors = loadAuthors();
  const pack = JSON.parse(readFileSync(OUT_ARTWORKS, "utf8"));
  const artworks = [];
  for (const a of pack.artworks || []) {
    const title = cleanTitle(a.title);
    if (!looksLikeArt(title, [])) continue;
    artworks.push({
      ...a,
      title,
      artist: cleanArtist(a.artist),
      date: displayDate(a.date, a.year, a.century)
    });
  }
  artworks.sort((a, b) => (b.width || 0) - (a.width || 0) || a.title.localeCompare(b.title));
  const meta = buildMeta(artworks, authors);
  writeFileSync(OUT_ARTWORKS, JSON.stringify({ artworks }) + "\n");
  writeFileSync(OUT_META, JSON.stringify(meta, null, 2) + "\n");
  console.log("[gallery] polished " + artworks.length + " artworks → public/gallery/");
}

async function main() {
  if (process.argv.includes("--polish")) {
    polishExisting();
    return;
  }
  mkdirSync(CACHE_DIR, { recursive: true });
  mkdirSync(dirname(OUT_ARTWORKS), { recursive: true });
  const authors = loadAuthors();
  console.log("[gallery] " + authors.length + " catalog fathers (skipping collections)");
  const fathers = await resolveFathers(authors);
  const withQid = fathers.filter((f) => f.qid).length;
  console.log("[gallery] " + withQid + " with human Wikidata ids");

  const merged = new Map();
  function addAll(list) {
    for (const a of list) {
      const prev = merged.get(a.id);
      merged.set(a.id, prev ? mergeArtwork(prev, a) : a);
    }
  }

  for (const father of fathers) {
    try {
      addAll(await collectFather(father));
    } catch (err) {
      console.warn("[gallery] " + father.id + " failed: " + err.message);
    }
  }
  for (const event of BIBLICAL_EVENTS) {
    try {
      addAll(await collectEvent(event));
    } catch (err) {
      console.warn("[gallery] event " + event.id + " failed: " + err.message);
    }
  }

  const artworks = [...merged.values()].sort((a, b) => (b.width || 0) - (a.width || 0) || a.title.localeCompare(b.title));
  const meta = buildMeta(artworks, authors);
  writeFileSync(OUT_ARTWORKS, JSON.stringify({ artworks }) + "\n");
  writeFileSync(OUT_META, JSON.stringify(meta, null, 2) + "\n");
  console.log(
    "[gallery] wrote " +
      artworks.length +
      " artworks, " +
      meta.counts.fathersCovered +
      " fathers, " +
      meta.events.length +
      " events → public/gallery/"
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
