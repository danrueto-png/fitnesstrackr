"use client";

import { useEffect, useState } from "react";
import { Copy, Trash2 } from "lucide-react";

interface ShareLink {
  token: string;
  createdAt: string;
  photoCount: number;
}

const endpoint = "/api/meal-gallery/share";

export function FoodGallerySharing({ selected, onCreated }: { selected: string[]; onCreated: () => void }) {
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const request = new AbortController();
    fetch(endpoint, { signal: request.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load share links.");
        setLinks((await response.json()).links);
      })
      .catch(() => { if (!request.signal.aborted) setError("Could not load share links."); })
      .finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, []);

  async function save(input: { action: "create"; ids: string[] } | { action: "revoke"; token: string }) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? "Could not update share links.");
      if (input.action === "create") {
        setLinks((current) => [data.link, ...current]);
        onCreated();
        setNotice("Gallery link created.");
      } else {
        setLinks((current) => current.filter((link) => link.token !== input.token));
        setNotice("Gallery link deleted.");
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update share links.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card food-share-panel" aria-label="Share food gallery">
      <p>Anyone with a link can view the photos you select.</p>
      <button type="button" className="compact" disabled={busy || loading || !selected.length}
        onClick={() => void save({ action: "create", ids: selected })}>
        Create link · {selected.length} selected
      </button>
      {loading && <p role="status">Loading share links…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {links.map((link) => {
        const path = `/share/food/${link.token}`;
        return (
          <div className="food-share-link" key={link.token}>
            <a href={path} target="_blank" rel="noreferrer">
              {link.photoCount} {link.photoCount === 1 ? "photo" : "photos"} · {new Date(link.createdAt).toLocaleDateString("en-GB")}
            </a>
            <button type="button" className="secondary compact" aria-label="Copy share link" disabled={busy}
              onClick={() => {
                void navigator.clipboard.writeText(new URL(path, window.location.origin).href)
                  .then(() => setNotice("Link copied."))
                  .catch(() => setError("Could not copy the link. Open it to copy its address."));
              }}><Copy size={16} /></button>
            <button type="button" className="secondary compact" aria-label="Delete share link" disabled={busy}
              onClick={() => {
                if (window.confirm("Delete this share link? Anyone using it will lose access.")) {
                  void save({ action: "revoke", token: link.token });
                }
              }}><Trash2 size={16} /></button>
          </div>
        );
      })}
    </section>
  );
}
