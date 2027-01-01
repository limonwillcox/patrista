# Art gallery collection

The gallery at `/gallery` shows church-history art from [Wikimedia Commons](https://commons.wikimedia.org/). Images are not copied into this repo: `public/gallery/artworks.json` holds title, artist, date, license, Commons URL, and thumbnail URLs. Cloudflare Pages has a 20,000-file limit; keeping the pictures on Commons is how the gallery stays well under it.

## Refresh the collection

Needs network. Wikimedia requires a descriptive User-Agent (already set in the script).

```bash
pnpm gallery:fetch
```

Useful flags:

```bash
node scripts/gallery/fetch-commons.mjs --per-father=28 --per-event=18
node scripts/gallery/fetch-commons.mjs --polish   # clean titles/artists/dates in the shipped JSON, no network
```

The script:

1. Reads catalog author ids from `server/englishWorks.ts` (skipping collections such as councils).
2. Resolves each Father to a Wikidata id (from `src/data/fatherSameAs.json`, then English Wikipedia).
3. Collects Commons files from “in art” / paintings / icons categories and from `haswbstatement:P180=<qid>`.
4. Collects biblical-event files from the categories in `scripts/gallery/events.mjs`.
5. Keeps only public-domain, CC0, CC BY, and CC BY-SA files.
6. Attaches Orthodox / Catholic / Protestant / icon facets only when Commons categories support them. Unlabelled works stay in the gallery but out of those filters.

API responses are cached in `data/gallery/cache/` (gitignored). Re-running is mostly a merge of already-fetched pages.

Writes:

- `public/gallery/artworks.json` — every kept work
- `public/gallery/meta.json` — counts, per-Father previews, event list
