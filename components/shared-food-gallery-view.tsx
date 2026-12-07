"use client";

import { ArrowLeft, ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import { useState } from "react";
import { CATEGORY_LABELS, fmtGram, fmtKcal } from "../app/types";
import type { SharedMealGalleryItem } from "../lib/meal-gallery-share";
import { MealCategoryIcon } from "./icons";

interface SharedFoodGalleryViewProps {
  token: string;
  photos: SharedMealGalleryItem[];
}

export function SharedFoodGalleryView({ token, photos }: SharedFoodGalleryViewProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const activePhoto = activeIndex != null ? (photos[activeIndex] ?? null) : null;

  const dateSpanLabel = (() => {
    if (photos.length === 0) return "";
    const days = photos.map((p) => p.localDay).sort();
    const first = days[0];
    const last = days[days.length - 1];
    return first === last ? first : `${first} – ${last}`;
  })();

  if (activePhoto && activeIndex != null) {
    const imgSrc = `/api/meal-gallery/shared/${token}/${encodeURIComponent(activePhoto.id)}`;
    return (
      <div style={{ display: "grid", gap: ".75rem" }}>
        <div className="page-header" style={{ marginBottom: ".1rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: ".6rem", width: "100%", justifyContent: "space-between" }}>
            <button
              type="button"
              className="secondary compact"
              onClick={() => setActiveIndex(null)}
              style={{ minHeight: "36px" }}
            >
              <ArrowLeft size={16} /> Back
            </button>
            <div className="num" style={{ fontSize: ".85rem", fontWeight: 650, color: "var(--muted)" }}>
              {activeIndex + 1} / {photos.length}
            </div>
            <a
              href={imgSrc}
              target="_blank"
              rel="noopener noreferrer"
              className="secondary compact download-link-btn"
              style={{ minHeight: "36px" }}
            >
              Full image <ExternalLink size={13} />
            </a>
          </div>
        </div>

        <section
          className="card"
          style={{
            padding: 0,
            overflow: "hidden",
            position: "relative",
            background: "var(--surface)",
            display: "grid",
            placeItems: "center",
          }}
        >
          <img
            src={imgSrc}
            alt={activePhoto.name}
            style={{
              display: "block",
              width: "100%",
              maxHeight: "65vh",
              objectFit: "contain",
              background: "rgba(0,0,0,.35)",
            }}
          />
          {photos.length > 1 && (
            <button
              type="button"
              aria-label="Previous meal photo"
              onClick={() => setActiveIndex((activeIndex - 1 + photos.length) % photos.length)}
              style={{
                position: "absolute",
                left: ".6rem",
                top: "50%",
                transform: "translateY(-50%)",
                width: "38px",
                height: "38px",
                borderRadius: "999px",
                border: "1px solid rgba(255,255,255,.25)",
                background: "rgba(0,0,0,.55)",
                color: "#fff",
                display: "grid",
                placeItems: "center",
                cursor: "pointer",
                padding: 0,
              }}
            >
              <ChevronLeft size={20} />
            </button>
          )}
          {photos.length > 1 && (
            <button
              type="button"
              aria-label="Next meal photo"
              onClick={() => setActiveIndex((activeIndex + 1) % photos.length)}
              style={{
                position: "absolute",
                right: ".6rem",
                top: "50%",
                transform: "translateY(-50%)",
                width: "38px",
                height: "38px",
                borderRadius: "999px",
                border: "1px solid rgba(255,255,255,.25)",
                background: "rgba(0,0,0,.55)",
                color: "#fff",
                display: "grid",
                placeItems: "center",
                cursor: "pointer",
                padding: 0,
              }}
            >
              <ChevronRight size={20} />
            </button>
          )}
        </section>

        <section className="card" style={{ display: "grid", gap: ".6rem" }} aria-label="Meal nutrition metrics">
          <div style={{ display: "flex", alignItems: "center", gap: ".4rem", flexWrap: "wrap" }}>
            <span className="pill" style={{ fontSize: ".7rem" }}>
              <MealCategoryIcon category={activePhoto.category} size={12} />
              {CATEGORY_LABELS[activePhoto.category]}
            </span>
            <span className="num" style={{ fontSize: ".78rem", color: "var(--muted)" }}>
              {activePhoto.localDay} · {activePhoto.localTime}
            </span>
            {activePhoto.qualityGrade && (
              <span className={`pill score-pill-${activePhoto.qualityGrade}`} style={{ fontSize: ".7rem" }}>
                Heuristic {activePhoto.qualityScore ?? "—"} · {activePhoto.qualityGrade}
              </span>
            )}
          </div>
          <h2 style={{ fontSize: "1.1rem", margin: 0 }}>{activePhoto.name}</h2>
          <div className="energy-strip" style={{ gridTemplateColumns: "repeat(5, minmax(0, 1fr))", marginTop: 0 }}>
            <div className="energy-cell">
              <span>Calories</span>
              <strong className="num">{fmtKcal(activePhoto.calories)}</strong>
            </div>
            <div className="energy-cell">
              <span>Protein</span>
              <strong className="num">{fmtGram(activePhoto.proteinG)}</strong>
            </div>
            <div className="energy-cell">
              <span>Carbs</span>
              <strong className="num">{fmtGram(activePhoto.carbsG)}</strong>
            </div>
            <div className="energy-cell">
              <span>Fat</span>
              <strong className="num">{fmtGram(activePhoto.fatG)}</strong>
            </div>
            <div className="energy-cell">
              <span>Fibre</span>
              <strong className="num">{fmtGram(activePhoto.fibreG)}</strong>
            </div>
          </div>

          {activePhoto.items.length > 0 && (
            <div style={{ display: "grid", gap: ".32rem", marginTop: ".15rem", paddingTop: ".55rem", borderTop: "1px solid var(--border)" }}>
              <span className="eyebrow">Logged ingredients ({activePhoto.items.length})</span>
              {activePhoto.items.map((item, idx) => (
                <div key={`${item.name}-${idx}`} className="split-row" style={{ fontSize: ".8rem" }}>
                  <span style={{ color: "var(--text)" }}>
                    {item.name}
                    {item.amount != null ? (
                      <span style={{ color: "var(--muted)" }}> · {item.amount} {item.unit}</span>
                    ) : null}
                  </span>
                  <span className="num" style={{ color: "var(--muted)", flexShrink: 0 }}>
                    {item.calories != null ? `${fmtKcal(item.calories)} kcal` : "—"}
                    {item.proteinG != null ? ` · P ${fmtGram(item.proteinG)}` : ""}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: ".85rem" }}>
      <header className="page-header" style={{ marginBottom: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: ".6rem", minWidth: 0 }}>
          <span className="brand-badge" aria-hidden="true">FT</span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: ".74rem", fontWeight: 700, color: "var(--accent)", textTransform: "uppercase", letterSpacing: ".05em" }}>
              FitnessTrackr Food Gallery
            </div>
            <h1 style={{ fontSize: "clamp(1.25rem, 4vw, 1.65rem)", margin: 0 }}>Shared meal log</h1>
            <div style={{ fontSize: ".78rem", color: "var(--muted)" }}>
              {photos.length} {photos.length === 1 ? "meal" : "meals"}
              {dateSpanLabel ? ` · ${dateSpanLabel}` : ""}
            </div>
          </div>
        </div>
      </header>

      {photos.length > 0 ? (
        <div className="food-photo-grid shared-gallery-grid">
          {photos.map((item, idx) => {
            const src = `/api/meal-gallery/shared/${token}/${encodeURIComponent(item.id)}`;
            return (
              <button
                type="button"
                key={item.id}
                className="card food-photo-tile"
                onClick={() => setActiveIndex(idx)}
                aria-label={`View ${item.name}, ${fmtKcal(item.calories)} kcal`}
              >
                <img src={src} alt={item.name} loading="lazy" />
                <div style={{ padding: ".52rem .62rem", display: "grid", gap: ".2rem" }}>
                  <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: ".35rem" }}>
                    <strong style={{ fontSize: ".85rem", lineHeight: 1.25 }}>{item.name}</strong>
                    {item.qualityGrade && (
                      <span className={`pill score-pill-${item.qualityGrade}`} style={{ fontSize: ".65rem", padding: ".05rem .35rem", minHeight: "18px" }}>
                        {item.qualityGrade}
                      </span>
                    )}
                  </div>
                  <div className="num" style={{ fontSize: ".74rem", color: "var(--muted)" }}>
                    {item.localDay} · {item.localTime}
                  </div>
                  <div className="num" style={{ fontSize: ".76rem", fontWeight: 600 }}>
                    {fmtKcal(item.calories)} kcal · P {fmtGram(item.proteinG)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <section className="card">
          <p className="empty" style={{ padding: "1.25rem 0", margin: 0 }}>No photos are available in this gallery.</p>
        </section>
      )}

    </div>
  );
}
