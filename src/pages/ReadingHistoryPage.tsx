import { useEffect } from "react";
import { Link } from "react-router-dom";
import { accountsEnabled, useAccount } from "../lib/account";
import { removeHistory, useReadingHistory } from "../lib/readingHistory";
import { useApp } from "../context/AppContext";

function whenLabel(at: number): string {
  if (!at) return "";
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** Places already read, newest first. Same layout as Bookmarks. */
export function ReadingHistoryPage() {
  const visits = useReadingHistory();
  const account = useAccount();
  const { setLoginOpen } = useApp();
  useEffect(() => {
    document.title = "Reading history · Patrista";
  }, []);
  return (
    <div className="prose bookmarks-page">
      <h1>Reading history</h1>
      {visits.length ? (
        <ul className="bookmarks-list">
          {visits.map((b) => {
            const note = [b.note, whenLabel(b.at)].filter(Boolean).join(" · ");
            return (
              <li key={b.id}>
                <Link className="bookmarks-link" to={b.path}>
                  <span className="bookmarks-title">{b.title}</span>
                  {note ? <span className="bookmarks-note">{note}</span> : null}
                </Link>
                <button
                  type="button"
                  className="icon-btn bookmarks-remove"
                  aria-label={"Remove " + b.title + " from reading history"}
                  title="Remove"
                  onClick={() => removeHistory(b.id)}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p>
          Nothing read yet. Open a chapter of a Father&apos;s work and it will be listed here, newest first.
        </p>
      )}
      {accountsEnabled && !account ? (
        <p className="bookmarks-hint">
          Reading history is kept in this browser.{" "}
          <button type="button" className="link-btn" onClick={() => setLoginOpen(true)}>
            Sign in
          </button>{" "}
          to have it on every device.
        </p>
      ) : null}
    </div>
  );
}
