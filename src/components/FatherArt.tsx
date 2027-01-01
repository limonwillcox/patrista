import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { fetchGalleryMeta, galleryHref, type GalleryFather } from "../lib/gallery";
import "../styles/gallery.css";

/** A short strip of Commons works on a Father's page, linking into the gallery. */
export function FatherArt({ authorId, name }: { authorId: string; name: string }) {
  const [row, setRow] = useState<GalleryFather | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchGalleryMeta().then((meta) => {
      if (!alive) return;
      setRow(meta?.fathers.find((f) => f.id === authorId) ?? null);
    });
    return () => {
      alive = false;
    };
  }, [authorId]);
  if (!row || !row.previews.length) return null;
  return (
    <section className="fathers-art" aria-labelledby="fathers-art-title">
      <h2 id="fathers-art-title">In art</h2>
      <ul className="fathers-art-list">
        {row.previews.map((p) => (
          <li key={p.id}>
            <Link to={galleryHref({ father: authorId, id: p.id })} aria-label={p.title}>
              <img src={p.thumb} alt="" width={160} height={200} loading="lazy" decoding="async" />
            </Link>
          </li>
        ))}
      </ul>
      <Link className="fathers-art-more" to={galleryHref({ father: authorId })}>
        {row.count} {row.count === 1 ? "work" : "works"} of {name} in the gallery
      </Link>
    </section>
  );
}
