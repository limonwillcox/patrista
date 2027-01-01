/** Art gallery: filter, search, and layout helpers over Commons metadata. */

export type Tradition = "orthodox" | "catholic" | "protestant";

export type Artwork = {
  id: string;
  title: string;
  artist: string;
  date: string;
  year: number | null;
  century: number | null;
  license: string;
  licenseUrl: string;
  commonsPage: string;
  thumb: string;
  image: string;
  width: number;
  height: number;
  fathers: string[];
  event: string | null;
  traditions: Tradition[];
  icon: boolean;
};

export type GalleryFather = {
  id: string;
  name: string;
  count: number;
  previews: { id: string; thumb: string; title: string }[];
};

export type GalleryEvent = {
  id: string;
  label: string;
  count: number;
};

export type GalleryCounts = {
  artworks: number;
  fathersCovered: number;
  fathers: number;
  biblical: number;
  orthodox: number;
  catholic: number;
  protestant: number;
  icons: number;
  centuries: Record<string, number>;
};

export type GalleryMeta = {
  generated: string;
  source: string;
  counts: GalleryCounts;
  fathers: GalleryFather[];
  events: GalleryEvent[];
};

export type GalleryFilter =
  | "all"
  | "fathers"
  | "biblical"
  | "orthodox"
  | "catholic"
  | "protestant"
  | "icons"
  | `century-${number}`;

export const GALLERY_PATH = "/gallery";

export function galleryHref(opts: { q?: string; filter?: string; father?: string; event?: string; id?: string } = {}): string {
  const p = new URLSearchParams();
  if (opts.q) p.set("q", opts.q);
  if (opts.filter && opts.filter !== "all") p.set("filter", opts.filter);
  if (opts.father) p.set("father", opts.father);
  if (opts.event) p.set("event", opts.event);
  if (opts.id) p.set("id", opts.id);
  const qs = p.toString();
  return qs ? GALLERY_PATH + "?" + qs : GALLERY_PATH;
}

export function parseGalleryFilter(raw: string | null): GalleryFilter {
  if (!raw) return "all";
  if (raw === "fathers" || raw === "biblical" || raw === "orthodox" || raw === "catholic" || raw === "protestant" || raw === "icons")
    return raw;
  const century = raw.match(/^century-(\d+)$/);
  if (century) return ("century-" + Number(century[1])) as GalleryFilter;
  return "all";
}

export function artworkMatchesFilter(art: Artwork, filter: GalleryFilter): boolean {
  if (filter === "all") return true;
  if (filter === "fathers") return art.fathers.length > 0;
  if (filter === "biblical") return Boolean(art.event);
  if (filter === "orthodox") return art.traditions.includes("orthodox");
  if (filter === "catholic") return art.traditions.includes("catholic");
  if (filter === "protestant") return art.traditions.includes("protestant");
  if (filter === "icons") return art.icon;
  if (filter.startsWith("century-")) return art.century === Number(filter.slice("century-".length));
  return true;
}

function haystack(art: Artwork, fatherNames: Map<string, string>): string {
  const names = art.fathers.map((id) => fatherNames.get(id) || id).join(" ");
  return (art.title + " " + art.artist + " " + names + " " + art.date).toLowerCase();
}

export function filterArtworks(
  artworks: Artwork[],
  opts: {
    q?: string;
    filter?: GalleryFilter;
    father?: string;
    event?: string;
    fatherNames?: Map<string, string>;
  }
): Artwork[] {
  const filter = opts.filter || "all";
  const needle = (opts.q || "").trim().toLowerCase();
  const names = opts.fatherNames || new Map();
  return artworks.filter((art) => {
    if (!artworkMatchesFilter(art, filter)) return false;
    if (opts.father && !art.fathers.includes(opts.father)) return false;
    if (opts.event && art.event !== opts.event) return false;
    if (needle && !haystack(art, names).includes(needle)) return false;
    return true;
  });
}

export type PackedRow = { items: { art: Artwork; width: number }[]; height: number };

/** Flickr-style justified rows: each row fills the container width at a shared height. */
export function packJustified(artworks: Artwork[], containerWidth: number, targetHeight: number, gap: number): PackedRow[] {
  if (containerWidth <= 0 || !artworks.length) return [];
  const rows: PackedRow[] = [];
  let row: Artwork[] = [];
  let aspects = 0;
  const flush = (force: boolean) => {
    if (!row.length) return;
    const gaps = gap * Math.max(0, row.length - 1);
    const stretched = (containerWidth - gaps) / Math.max(aspects, 0.01);
    const height = force
      ? aspects * targetHeight + gaps >= containerWidth * 0.6
        ? stretched
        : Math.min(targetHeight, stretched)
      : stretched;
    const items = row.map((art) => {
      const aspect = (art.width || 1) / (art.height || 1);
      return { art, width: Math.max(1, aspect * height) };
    });
    rows.push({ items, height });
    row = [];
    aspects = 0;
  };
  for (const art of artworks) {
    const aspect = (art.width || 1) / (art.height || 1);
    row.push(art);
    aspects += aspect;
    const widthAtTarget = aspects * targetHeight + gap * (row.length - 1);
    if (widthAtTarget >= containerWidth && row.length > 0) flush(false);
  }
  flush(true);
  return rows;
}

export function ordinalCentury(n: number): string {
  const v = n % 100;
  const suffix = v >= 11 && v <= 13 ? "th" : v % 10 === 1 ? "st" : v % 10 === 2 ? "nd" : v % 10 === 3 ? "rd" : "th";
  return n + suffix;
}

const cache = new Map<string, Promise<unknown>>();

function getJson<T>(path: string): Promise<T | null> {
  let p = cache.get(path);
  if (!p) {
    p = fetch(path)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    cache.set(path, p);
  }
  return p as Promise<T | null>;
}

export function fetchGalleryMeta(): Promise<GalleryMeta | null> {
  return getJson<GalleryMeta>("/gallery/meta.json");
}

export function fetchGalleryArtworks(): Promise<Artwork[] | null> {
  return getJson<{ artworks: Artwork[] }>("/gallery/artworks.json").then((data) => data?.artworks ?? null);
}
