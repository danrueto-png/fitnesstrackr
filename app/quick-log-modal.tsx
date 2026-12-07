"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Camera, History, Scale, Search, Star, Utensils, X } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { displayUnit, displayValue, metrics } from "../lib/metrics";
import type { FoodLibrary, TrackerSnapshot } from "./types";

type QuickTab = "actions" | "meal" | "body";
type BodyMode = "weight" | "circumference" | "physique";

export type QuickLogSavedFood = FoodLibrary["saved"][number];

interface QuickLogModalProps {
  open: boolean;
  defaultDay: string;
  tracker: TrackerSnapshot;
  busy: boolean;
  onClose: () => void;
  onOpenMealComposer: (opts?: { openBarcode?: boolean; initialTab?: "search" | "favourites" | "barcode" }) => void;
  onQuickLogFood: (food: QuickLogSavedFood, day: string) => Promise<boolean>;
  onSaveTracker: (action: object, successMessage: string) => Promise<void>;
  onOpenPhysiqueCheckin: () => void;
}

export function QuickLogModal({
  open,
  defaultDay,
  tracker,
  busy,
  onClose,
  onOpenMealComposer,
  onQuickLogFood,
  onSaveTracker,
  onOpenPhysiqueCheckin,
}: QuickLogModalProps) {
  const [tab, setTab] = useState<QuickTab>("actions");
  const [bodyMode, setBodyMode] = useState<BodyMode>("weight");
  const [query, setQuery] = useState("");
  const [foods, setFoods] = useState<QuickLogSavedFood[]>([]);
  const [loadingFoods, setLoadingFoods] = useState(false);
  const [loggingId, setLoggingId] = useState<string | null>(null);
  const [weightInput, setWeightInput] = useState("");

  const content = useRef<HTMLDivElement>(null);
  const handingOff = useRef(false);

  useEffect(() => {
    if (!open) return;
    setTab("actions");
    handingOff.current = false;
    const viewport = window.visualViewport;
    let frame = 0;
    const resize = () => {
      frame = 0;
      const height = Math.round(viewport?.height ?? window.innerHeight);
      const top = Math.max(0, Math.round(viewport?.offsetTop ?? 0));
      const el = content.current;
      if (!el) return;
      el.style.setProperty("--quick-height", `${height}px`);
      el.style.setProperty("--quick-top", `${top}px`);
      el.style.setProperty("--quick-bottom", `${Math.max(0, Math.round(window.innerHeight - height - top))}px`);
      el.setAttribute("data-viewport-scrolled", top > 0 ? "true" : "false");
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(resize);
    };
    resize();
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [open]);

  function launch(action: () => void) {
    handingOff.current = true;
    onClose();
    window.setTimeout(action, 140);
  }

  const units = tracker.settings.units;
  const weightMetric = metrics.find((m) => m.key === "weight")!;

  useEffect(() => {
    if (!open || tab !== "meal") return;
    let active = true;
    const timer = window.setTimeout(() => {
      setLoadingFoods(true);
      fetch(`/api/nutrition?library=${encodeURIComponent(query.trim())}`, { cache: "no-store" })
        .then(async (res) => (res.ok ? ((await res.json()) as FoodLibrary) : null))
        .then((lib) => {
          if (active && lib) setFoods(lib.saved.slice(0, 8));
        })
        .catch(() => undefined)
        .finally(() => {
          if (active) setLoadingFoods(false);
        });
    }, query ? 180 : 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, tab, query]);

  async function handleQuickFood(food: QuickLogSavedFood) {
    setLoggingId(food.id);
    try {
      const ok = await onQuickLogFood(food, defaultDay);
      if (ok) onClose();
    } finally {
      setLoggingId(null);
    }
  }

  async function submitWeight(e: FormEvent) {
    e.preventDefault();
    const raw = Number(weightInput.replace(",", "."));
    if (!Number.isFinite(raw) || raw <= 0) return;
    const kg = raw / displayValue(1, weightMetric, units);
    await onSaveTracker(
      { action: "log", data: { date: defaultDay, values: [{ key: "weight", value: kg }], note: "" } },
      "Weight saved.",
    );
    setWeightInput("");
    onClose();
  }

  async function submitCircumference(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const keys = ["waist", "chest", "left-bicep", "right-bicep"] as const;
    const values = keys.flatMap((key) => {
      const metric = metrics.find((m) => m.key === key)!;
      const raw = String(form.get(key) ?? "").trim();
      if (!raw) return [];
      const parsed = Number(raw.replace(",", "."));
      if (!Number.isFinite(parsed) || parsed <= 0) return [];
      return [{ key, value: parsed / displayValue(1, metric, units) }];
    });
    if (!values.length) return;
    await onSaveTracker(
      { action: "log", data: { date: defaultDay, values, note: "" } },
      "Measurements saved.",
    );
    onClose();
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="quick-sheet-overlay" />
        <Dialog.Content
          ref={content}
          className={`quick-sheet ${tab === "actions" ? "quick-sheet-launcher" : "quick-sheet-editor"}`}
          aria-describedby="quick-sheet-description"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            content.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!handingOff.current) document.querySelector<HTMLButtonElement>('[aria-label="Quick log"]')?.focus();
          }}
        >
          <div className="quick-sheet-header">
            <div className="sheet-grabber" aria-hidden="true" />
            <div className="split-row">
              {tab !== "actions" && (
                <button
                  className="secondary icon-btn"
                  type="button"
                  aria-label="Back to logging actions"
                  onClick={() => setTab("actions")}
                >
                  <ArrowLeft size={19} />
                </button>
              )}
              <Dialog.Title>
                {tab === "actions" ? "Quick Log" : tab === "meal" ? "Recent foods" : "Body measurements"}
              </Dialog.Title>
              <button type="button" className="secondary icon-btn" aria-label="Close quick log" disabled={busy} onClick={onClose}>
                <X size={19} />
              </button>
            </div>
            <Dialog.Description id="quick-sheet-description" className={tab === "actions" ? "sr-only" : "ow-detail"}>
              {tab === "actions" ? "Choose what to log" : `Logging for ${defaultDay}`}
            </Dialog.Description>
          </div>

          <div
            className="quick-sheet-body"
            onFocusCapture={(event) => {
              const target = event.target;
              if (target instanceof HTMLElement && target.matches("input,textarea,select")) {
                window.setTimeout(() => target.scrollIntoView({ block: "nearest", inline: "nearest" }), 180);
              }
            }}
          >
            {tab === "actions" && (
              <div className="quick-action-grid quick-action-grid-compact">
                <button type="button" onClick={() => launch(() => onOpenMealComposer({ initialTab: "search" }))}>
                  <span><Search size={22} /></span>
                  Search food
                </button>
                <button type="button" onClick={() => setTab("meal")}>
                  <span><History size={22} /></span>
                  Recent foods
                </button>
                <button type="button" onClick={() => launch(() => onOpenMealComposer({ openBarcode: true, initialTab: "barcode" }))}>
                  <span><Camera size={22} /></span>
                  Scan food
                </button>
                <button type="button" onClick={() => setTab("body")}>
                  <span><Scale size={22} /></span>
                  Body
                </button>
              </div>
            )}

            {tab === "meal" && (
              <div style={{ display: "grid", gap: ".65rem" }}>
                <div className="search-field-row">
                  <Search size={16} className="search-field-icon" aria-hidden="true" />
                  <input
                    type="search"
                    placeholder="Filter saved foods & favourite meals…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: ".45rem" }}>
                  <button
                    type="button"
                    className="compact"
                    onClick={() => launch(() => onOpenMealComposer({ initialTab: "search" }))}
                  >
                    <Utensils size={14} /> Search Food
                  </button>
                  <button
                    type="button"
                    className="secondary compact"
                    onClick={() => launch(() => onOpenMealComposer({ initialTab: "favourites" }))}
                  >
                    <Star size={14} /> Favourites
                  </button>
                  <button
                    type="button"
                    className="secondary compact"
                    onClick={() => launch(() => onOpenMealComposer({ openBarcode: true, initialTab: "barcode" }))}
                  >
                    <Camera size={14} /> Barcode
                  </button>
                </div>

                <div style={{ display: "grid", gap: ".45rem" }}>
                  <span className="eyebrow">1-Tap Saved &amp; Recent</span>
                  {loadingFoods ? (
                    <p className="empty" style={{ padding: ".8rem 0" }}>Loading saved foods…</p>
                  ) : foods.length === 0 ? (
                    <p className="empty" style={{ padding: ".8rem 0" }}>
                      No saved foods matched. Open Search Food to look up foods or create custom items.
                    </p>
                  ) : (
                    <div className="quicklog-grid">
                      {foods.map((food) => (
                        <button
                          key={food.id}
                          type="button"
                          className="card card-interactive"
                          disabled={busy || loggingId === food.id}
                          style={{ padding: ".65rem .8rem", gap: ".2rem" }}
                          onClick={() => void handleQuickFood(food)}
                        >
                          <div className="split-row">
                            <strong style={{ fontSize: ".85rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {food.name}
                            </strong>
                            <span className="pill accent-soft" style={{ fontSize: ".68rem", padding: ".1rem .45rem" }}>
                              + Log
                            </span>
                          </div>
                          <div className="num" style={{ fontSize: ".74rem", color: "var(--muted)" }}>
                            {food.calories != null ? `${Math.round(food.calories)} kcal` : "—"}
                            {food.proteinG != null ? ` · P ${Math.round(food.proteinG)}g` : ""}
                            {food.carbsG != null ? ` · C ${Math.round(food.carbsG)}g` : ""}
                            {food.fatG != null ? ` · F ${Math.round(food.fatG)}g` : ""}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === "body" && (
              <div style={{ display: "grid", gap: ".75rem" }}>
                <div style={{ display: "flex", gap: ".45rem", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className={bodyMode === "weight" ? "compact" : "secondary compact"}
                    onClick={() => setBodyMode("weight")}
                  >
                    <Scale size={14} /> Weight
                  </button>
                  <button
                    type="button"
                    className={bodyMode === "circumference" ? "compact" : "secondary compact"}
                    onClick={() => setBodyMode("circumference")}
                  >
                    Circumference
                  </button>
                  <button
                    type="button"
                    className={bodyMode === "physique" ? "compact" : "secondary compact"}
                    onClick={() => launch(onOpenPhysiqueCheckin)}
                  >
                    <Camera size={14} /> Physique Photo
                  </button>
                </div>

                {bodyMode === "weight" && (
                  <form onSubmit={(e) => void submitWeight(e)} className="card" style={{ gap: ".7rem" }}>
                    <label>
                      Body Weight ({displayUnit(weightMetric, units)})
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder={units === "metric" ? "e.g. 71.9" : "e.g. 158.5"}
                        value={weightInput}
                        onChange={(e) => setWeightInput(e.target.value)}
                        required
                      />
                    </label>
                    <button type="submit" disabled={busy}>
                      {busy ? "Saving…" : "Save Weight"}
                    </button>
                  </form>
                )}

                {bodyMode === "circumference" && (
                  <form onSubmit={(e) => void submitCircumference(e)} className="card" style={{ gap: ".7rem" }}>
                    <div className="input-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                      {(["waist", "chest", "left-bicep", "right-bicep"] as const).map((key) => {
                        const m = metrics.find((x) => x.key === key)!;
                        return (
                          <label key={key}>
                            {m.label} ({displayUnit(m, units)})
                            <input name={key} inputMode="decimal" placeholder="—" />
                          </label>
                        );
                      })}
                    </div>
                    <button type="submit" disabled={busy}>
                      {busy ? "Saving…" : "Save Circumferences"}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
