import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { fatherProfilePath } from "../lib/fatherPageMeta";
import {
  fetchGalleryArtworks,
  fetchGalleryMeta,
  filterArtworks,
  galleryHref,
  ordinalCentury,
  packJustified,
  parseGalleryFilter,
  type Artwork,
  type GalleryFilter,
  type GalleryMeta
} from "../lib/gallery";
import "../styles/gallery.css";

const PAGE = 36;
const GAP = 8;

export function GalleryPage() {
  const { setActivePassage, catalog } = useApp();
  const [params, setParams] = useSearchParams();
  const [meta, setMeta] = useState<GalleryMeta | null>(null);
  const [artworks, setArtworks] = useState<Artwork[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [width, setWidth] = useState(1200);
  const gridRef = useRef<HTMLDivElement>(null);

  const q = params.get("q") || "";
  const filter = parseGalleryFilter(params.get("filter"));
  const father = params.get("father") || "";
  const event = params.get("event") || "";
  const openId = params.get("id") || "";

  useEffect(() => {
    setActivePassage(null);
  }, [setActivePassage]);

  useEffect(() => {
    const previous = document.title;
    document.title = "Art gallery — Church history in pictures · Patrista";
    return () => {
      document.title = previous;
    };
  }, []);

  useEffect(() => {
    Promise.all([fetchGalleryMeta(), fetchGalleryArtworks()]).then(([m, list]) => {
      if (!list) return setFailed(true);
      setMeta(m);
      setArtworks(list);
    }, () => setFailed(true));
  }, []);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const read = () => setWidth(el.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [artworks]);

  useEffect(() => {
    setShown(PAGE);
  }, [q, filter, father, event]);

  const fatherNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of catalog?.authors || []) map.set(a.id, a.name);
    for (const f of meta?.fathers || []) map.set(f.id, f.name);
    return map;
  }, [catalog, meta]);

  const filtered = useMemo(() => {
    if (!artworks) return [];
    return filterArtworks(artworks, { q, filter, father: father || undefined, event: event || undefined, fatherNames });
  }, [artworks, q, filter, father, event, fatherNames]);

  const visible = filtered.slice(0, shown);
  const rowHeight = width < 760 ? 160 : 220;
  const rows = useMemo(() => packJustified(visible, width, rowHeight, GAP), [visible, width, rowHeight]);
  const openIndex = openId ? filtered.findIndex((a) => a.id === openId) : -1;
  const open = openIndex >= 0 ? filtered[openIndex] : null;

  function set(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (!v) next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  }

  const [suggest, setSuggest] = useState(false);
  const fatherHits = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle || !meta) return [];
    return meta.fathers.filter((f) => f.name.toLowerCase().includes(needle) || f.id.includes(needle)).slice(0, 7);
  }, [q, meta]);

  const centuries = Object.keys(meta?.counts.centuries || {})
    .map(Number)
    .sort((a, b) => a - b);

  if (failed) return <div className="gallery-page"><p className="gy-state">The gallery could not be loaded.</p></div>;
  if (!artworks) return <div className="gallery-page"><p className="gy-state">Loading the gallery…</p></div>;

  const fatherLabel = father ? fatherNames.get(father) || father : "";
  const eventLabel = event ? meta?.events.find((e) => e.id === event)?.label || event : "";

  return (
    <div className="gallery-page">
      <header className="gy-hero">
        <p className="gy-kicker">Church history</p>
        <h1>Art gallery</h1>
        <p className="gy-lede">
          Paintings, mosaics and icons of the Fathers and of Scripture, gathered from Wikimedia Commons.
          Every work here is public domain or freely licensed.
        </p>
        <div className="gy-tools">
          <div className="gy-finder">
            <input
              type="search"
              value={q}
              placeholder="Search fathers, titles, artists…"
              aria-label="Search the gallery"
              autoComplete="off"
              onChange={(e) => {
                set({ q: e.target.value || null, id: null });
                setSuggest(true);
              }}
              onFocus={() => setSuggest(true)}
              onBlur={() => setSuggest(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && fatherHits[0]) {
                  e.preventDefault();
                  set({ father: fatherHits[0].id, q: null, id: null });
                  setSuggest(false);
                }
                if (e.key === "Escape") setSuggest(false);
              }}
            />
            {suggest && fatherHits.length && q.trim() ? (
              <ul className="gy-finder-list">
                {fatherHits.map((f, i) => (
                  <li key={f.id}>
                    <button
                      type="button"
                      className={i === 0 ? "is-first" : undefined}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => set({ father: f.id, q: null, id: null })}
                    >
                      {f.name}
                      <span>{f.count}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <select
            className="gy-filter"
            aria-label="Filter the gallery"
            value={filter}
            onChange={(e) => set({ filter: e.target.value === "all" ? null : e.target.value, id: null })}
          >
            <option value="all">All works</option>
            <optgroup label="Subject">
              <option value="fathers">Fathers{count(meta?.counts.fathers)}</option>
              <option value="biblical">Biblical events{count(meta?.counts.biblical)}</option>
            </optgroup>
            <optgroup label="Tradition">
              <option value="orthodox">Orthodox only{count(meta?.counts.orthodox)}</option>
              <option value="catholic">Catholic only{count(meta?.counts.catholic)}</option>
              <option value="protestant">Protestant only{count(meta?.counts.protestant)}</option>
              <option value="icons">Icons only{count(meta?.counts.icons)}</option>
            </optgroup>
            {centuries.length ? (
              <optgroup label="By century">
                {centuries.map((n) => (
                  <option key={n} value={"century-" + n}>
                    {ordinalCentury(n)} century{count(meta?.counts.centuries?.[String(n)])}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </div>
      </header>

      {father || event ? (
        <div className="gy-chip-row">
          {father ? (
            <span className="gy-chip">
              {fatherLabel}
              <button type="button" aria-label={"Clear " + fatherLabel} onClick={() => set({ father: null })}>
                ×
              </button>
            </span>
          ) : null}
          {event ? (
            <span className="gy-chip">
              {eventLabel}
              <button type="button" aria-label={"Clear " + eventLabel} onClick={() => set({ event: null })}>
                ×
              </button>
            </span>
          ) : null}
        </div>
      ) : null}

      <p className="gy-count">
        {filtered.length} {filtered.length === 1 ? "work" : "works"}
        {filter !== "all" ? " · " + filterLabel(filter) : ""}
      </p>

      <div className="gy-grid-wrap" ref={gridRef}>
        {rows.map((row, ri) => (
          <div className="gy-row" key={ri} style={{ height: row.height }}>
            {row.items.map(({ art, width: w }, i) => (
              <button
                type="button"
                className={"gy-tile gy-enter"}
                key={art.id}
                style={{ width: w, height: row.height, animationDelay: Math.min(ri * 40 + i * 20, 400) + "ms" }}
                onClick={() => set({ id: art.id })}
                aria-label={art.title}
              >
                <img
                  src={art.thumb}
                  alt=""
                  width={Math.round(w)}
                  height={Math.round(row.height)}
                  loading={ri < 2 ? "eager" : "lazy"}
                  decoding="async"
                />
                <span className="gy-caption">
                  <strong>{art.title}</strong>
                  <span>
                    {art.artist}
                    {art.date ? " · " + art.date : ""}
                  </span>
                </span>
              </button>
            ))}
          </div>
        ))}
      </div>

      {!filtered.length ? <p className="gy-empty">No works match that search.</p> : null}
      {shown < filtered.length ? (
        <button type="button" className="gy-more" onClick={() => setShown((n) => n + PAGE)}>
          More works
        </button>
      ) : null}

      <p className="gy-credit">
        Images from{" "}
        <a href="https://commons.wikimedia.org/">Wikimedia Commons</a>
        {meta?.generated ? ", collected " + meta.generated.slice(0, 10) : ""}. Each work links to its file page
        and license.
      </p>

      {open ? (
        <Detail
          art={open}
          fatherNames={fatherNames}
          eventLabel={meta?.events.find((e) => e.id === open.event)?.label || open.event}
          onClose={() => set({ id: null })}
          onPrev={openIndex > 0 ? () => set({ id: filtered[openIndex - 1].id }) : null}
          onNext={openIndex < filtered.length - 1 ? () => set({ id: filtered[openIndex + 1].id }) : null}
        />
      ) : null}
    </div>
  );
}

function count(n?: number): string {
  return n ? " (" + n + ")" : "";
}

function filterLabel(filter: GalleryFilter): string {
  if (filter === "fathers") return "Fathers";
  if (filter === "biblical") return "Biblical events";
  if (filter === "orthodox") return "Orthodox only";
  if (filter === "catholic") return "Catholic only";
  if (filter === "protestant") return "Protestant only";
  if (filter === "icons") return "Icons only";
  if (filter.startsWith("century-")) return ordinalCentury(Number(filter.slice(8))) + " century";
  return "All works";
}

function Detail({
  art,
  fatherNames,
  eventLabel,
  onClose,
  onPrev,
  onNext
}: {
  art: Artwork;
  fatherNames: Map<string, string>;
  eventLabel: string | null;
  onClose: () => void;
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") onPrev?.();
      if (e.key === "ArrowRight") onNext?.();
    }
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose, onPrev, onNext]);

  return (
    <div className="gy-detail" role="dialog" aria-modal="true" aria-labelledby="gy-detail-title">
      <button type="button" className="gy-detail-back" aria-label="Close" onClick={onClose} />
      <div className="gy-detail-card">
        <button type="button" className="gy-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
        <figure className="gy-detail-figure">
          <img src={art.image} alt={art.title} width={art.width} height={art.height} />
        </figure>
        <div className="gy-detail-copy">
          <h2 id="gy-detail-title">{art.title}</h2>
          <p className="gy-detail-meta">
            {art.artist}
            {art.date ? " · " + art.date : ""}
          </p>
          <dl>
            {art.fathers.length ? (
              <div>
                <dt>Father</dt>
                <dd>
                  {art.fathers.map((id, i) => (
                    <span key={id}>
                      {i ? ", " : null}
                      <Link to={fatherProfilePath(id)}>{fatherNames.get(id) || id}</Link>
                    </span>
                  ))}
                </dd>
              </div>
            ) : null}
            {art.event && eventLabel ? (
              <div>
                <dt>Event</dt>
                <dd>
                  <Link to={galleryHref({ event: art.event })}>{eventLabel}</Link>
                </dd>
              </div>
            ) : null}
            {art.traditions.length ? (
              <div>
                <dt>Tradition</dt>
                <dd>{art.traditions.map((t) => t[0].toUpperCase() + t.slice(1)).join(", ")}</dd>
              </div>
            ) : null}
            {art.icon ? (
              <div>
                <dt>Kind</dt>
                <dd>Icon</dd>
              </div>
            ) : null}
            <div>
              <dt>License</dt>
              <dd>
                {art.licenseUrl ? <a href={art.licenseUrl}>{art.license || "License"}</a> : art.license || "License"}
              </dd>
            </div>
            <div>
              <dt>Source</dt>
              <dd>
                <a href={art.commonsPage}>Wikimedia Commons file page</a>
              </dd>
            </div>
          </dl>
          <div className="gy-detail-nav">
            <button type="button" disabled={!onPrev} onClick={() => onPrev?.()}>
              Previous
            </button>
            <button type="button" disabled={!onNext} onClick={() => onNext?.()}>
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
