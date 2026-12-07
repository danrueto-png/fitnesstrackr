"use client";

import dynamic from "next/dynamic";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, Camera, ChevronRight, Plus, TrendingUp } from "lucide-react";
import { usePageStack, useSubpageNavigation } from "../components/dashboard-navigation";
import { EditWidgetsButton, WidgetEditor } from "../components/widget-controls";
import { bodyWidgets, resolveWidgetLayout, type WidgetItem } from "../lib/widget-layout";
import { Button } from "../components/ui/button";
import { AiInsightNote, InsightBadge, InsightDot } from "../components/metric-insight";
import { insightForDay, latestInsightForDay, type AiInsights } from "../lib/insight-model";
import { BodyMetricReport, bodyMetricDetails, type BodyWearableMetric } from "./body-metric-report";
import { ageOnDay, formatFitnessPercentile, formatMetricChange, metricHistory, metricReferences, waistHeightReference, wearableMetricInsight } from "../lib/metric-insights";
import {
  displayUnit,
  displayValue,
  metrics,
  readingsFor,
  weightReadingsThrough,
  weightTrend,
  recomp,
  summary,
  type Metric,
} from "../lib/metrics";
import type { DailyNutritionView } from "../lib/nutrition-data";
import { addDays } from "../lib/nutrition-model";
import { formatSourceLabel } from "../lib/source-priority";
import type { TrendMetricKind } from "./metric-trends-modal";
import { PhysiqueCheckinView } from "./physique-checkin-view";
import type { NutritionHistory, NutritionSettings, PulseInsightsView, TrackerSnapshot } from "./types";

const TrendChart = dynamic(() => import("./trends").then((m) => m.TrendChart), {
  ssr: false,
  loading: () => <p className="empty">Loading chart…</p>,
});

const numFmt = new Intl.NumberFormat("en", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const readout = (value: number | null | undefined, metric: Metric, units: "metric" | "imperial") =>
  value == null ? "—" : numFmt.format(displayValue(value, metric, units));

interface MeasurementsViewProps {
  snapshot: TrackerSnapshot;
  nutritionSettings?: NutritionSettings;
  history30?: NutritionHistory;
  daily?: DailyNutritionView;
  pulseInsights?: PulseInsightsView | null;
  aiInsights?: AiInsights;
  today: string;
  busy: boolean;
  widgetLayout?: WidgetItem[];
  onSaveWidgets: (items: WidgetItem[] | null) => Promise<void>;
  initialSubPage?: "physique" | null;
  onClearInitialSubPage?: () => void;
  onOpenTrends: (metric: TrendMetricKind) => void;
  onOpenSettings?: () => void;
  onSaveTracker: (action: object, successMessage: string) => Promise<void>;
  onMessage: (msg: string) => void;
}

type MeasurePage = BodyWearableMetric | "widgets" | "trends" | "log" | "physique" | null;
const metricFields = { vo2: "vo2Max", bodyfat: "bodyFatPct", "resting-hr": "restingHrBpm", hrv: "hrvRmssdMs" } as const;

export function MeasurementsView({
  snapshot,
  nutritionSettings,
  history30,
  daily,
  pulseInsights,
  aiInsights = {},
  today,
  busy,
  widgetLayout,
  onSaveWidgets,
  initialSubPage,
  onClearInitialSubPage,
  onOpenTrends,
  onOpenSettings,
  onSaveTracker,
  onMessage,
}: MeasurementsViewProps) {
  const { page, push, back, root } = usePageStack<MeasurePage>(null);
  useSubpageNavigation(page ? { back, root } : null);
  const [date, setDate] = useState(today);
  const [localMsg, setLocalMsg] = useState("");
  const [bioExpanded, setBioExpanded] = useState(false);
  const [trendMetric, setTrendMetric] = useState<string | undefined>(undefined);
  const { readings, settings } = snapshot;

  useEffect(() => {
    if (initialSubPage) {
      push(initialSubPage);
      onClearInitialSubPage?.();
    }
  }, [initialSubPage, onClearInitialSubPage]);

  const isFitbitMode =
    (nutritionSettings?.trackingMode ?? history30?.trackingMode ?? daily?.trackingMode) === "fitbit" &&
    (nutritionSettings?.wearableProfile ?? "full") !== "none";
  const showBiologicalAge = isFitbitMode && (nutritionSettings?.wearableProfile ?? "full") === "full";
  const recoveryRecords = [...(history30?.days ?? []).flatMap((d) => d.recovery ? [d.recovery] : []),
    ...(daily?.recovery ? [daily.recovery] : [])];
  const dayPulse = pulseInsights?.day === today ? pulseInsights : null;
  const sex = settings.biologicalSex === "male" || settings.biologicalSex === "female" ? settings.biologicalSex : null;
  const getMetric = (key: BodyWearableMetric) => {
    const field = metricFields[key];
    const history = metricHistory(recoveryRecords.flatMap((record) => {
      const value = record[field];
      return value == null || value <= 0 ? [] : [{ day: record.day, value, source: record.metricSources?.[field] ?? record.source }];
    }), today);
    const age = ageOnDay(settings.birthDate, history.latest?.day ?? today) ?? dayPulse?.biologicalAge.chronologicalAge ?? null;
    return { history, insight: wearableMetricInsight(key, history, age, sex) };
  };
  const bodyFat = getMetric("bodyfat");
  const vo2 = getMetric("vo2");
  const latestBodyFat = bodyFat.history.latest?.value ?? null;
  const latestVo2Max = vo2.history.latest?.value ?? null;
  const vo2Record = vo2.history.latest;

  const defaultHidden = new Set<string>(metrics.filter((metric, index) =>
    metric.key !== "weight" && index >= 4 && !readingsFor(readings, metric).length).map(({ key }) => key));
  defaultHidden.add("resting-hr");
  defaultHidden.add("hrv");
  const widgetDefaults = resolveWidgetLayout("body", undefined, defaultHidden);
  const widgets = resolveWidgetLayout("body", widgetLayout, defaultHidden);
  if (page === "resting-hr" || page === "hrv" || page === "bodyfat" || page === "vo2") {
    const report = page === "bodyfat" ? bodyFat : page === "vo2" ? vo2 : getMetric(page);
    return <BodyMetricReport metric={page} {...report} aiInsight={insightForDay(aiInsights, page, today)} onBack={back} />;
  }

  const weightMetric = metrics.find((m) => m.key === "weight")!;
  const hasWeightInsight = Boolean(insightForDay(aiInsights, "weight", today));
  const waistInsight = insightForDay(aiInsights, "waist", today);
  const bodyInsight = latestInsightForDay(aiInsights, ["weight", "waist", "bodyfat", "vo2", "resting-hr", "hrv"], today);
  const weightReadings = weightReadingsThrough(readings, snapshot.weightHistory ?? [...(history30?.days ?? []), ...(daily ? [daily] : [])], today, nutritionSettings?.sourceSettings?.weight);
  const weightSummary = summary(weightReadings, today);
  const latestWeightKg = weightSummary.latest?.value ?? null;
  const sparkFrom = addDays(today, -13);
  const recentTrend = weightTrend(weightReadings, today, sparkFrom);
  const trendValues = recentTrend.flatMap((point) => point.average == null ? [] : [point.average]);
  const minWeight = Math.min(...trendValues);
  const weightSpan = Math.max(...trendValues) - minWeight;
  let penDown = false;
  const weightSparkPath = trendValues.length < 2 ? "" : recentTrend.map(({ date, average }) => {
    if (average == null) { penDown = false; return ""; }
    const x = 3 + (Date.parse(date) - Date.parse(sparkFrom)) / (13 * 86_400_000) * 124;
    const y = weightSpan > 0 ? 30 - (average - minWeight) / weightSpan * 24 : 17;
    const command = penDown ? "L" : "M";
    penDown = true;
    return `${command}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");

  const selected = readings.filter((r) => r.date === date);
  const [waistMetric, leftMetric, rightMetric] = metrics;
  const [waist, left, right] = [waistMetric, leftMetric, rightMetric].map(
    (m) => summary(readingsFor(readings, m), today).latest?.value,
  );
  const waistReading = summary(readingsFor(readings, waistMetric), today).latest;
  const waistWeight = waistReading ? weightReadings.filter(({ date }) => date <= waistReading.date && date >= addDays(waistReading.date, -30)).at(-1)?.value : undefined;
  const waistGuide = waistReading && settings.heightCm ? waistHeightReference(waistReading.value, settings.heightCm, waistWeight, ageOnDay(settings.birthDate, waistReading.date)) : null;
  const ratio = (val: number | undefined, base: number | null | undefined) =>
    val != null && base != null && base > 0 ? (val / base).toFixed(2) : "—";

  const recentDates = [...new Set(readings.map((r) => r.date))]
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 12);

  function submitLog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalMsg("");
    const form = new FormData(event.currentTarget);
    const values = metrics.flatMap((metric) => {
      const raw = String(form.get(metric.key) ?? "").trim();
      if (raw === "") return [];
      const value = /^\d+(?:[.,]\d+)?$/.test(raw) ? Number(raw.replace(",", ".")) : NaN;
      return [{ key: metric.key, value: value / displayValue(1, metric, settings.units) }];
    });
    if (!values.length) {
      setLocalMsg("Enter at least one measurement.");
      return;
    }
    if (values.some(({ value }) => !Number.isFinite(value) || value <= 0)) {
      setLocalMsg("Enter positive numbers for measurements.");
      return;
    }
    const note = String(form.get("note") ?? "");
    void onSaveTracker(
      {
        action: "log",
        data: { date, values, note: note || (form.get("clearNotes") ? "" : undefined) },
      },
      "Measurements saved.",
    ).then(() => back());
  }

  if (page === "physique") {
    return (
      <PhysiqueCheckinView
        today={today}
        latestWeight={latestWeightKg}
        latestBodyFat={latestBodyFat}
        onBack={() => back()}
        onMessage={onMessage}
      />
    );
  }

  if (page === "trends") {
    return (
      <>
        <div className="page-header sticky-subpage-header" style={{ marginBottom: ".2rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: ".6rem", width: "100%", justifyContent: "space-between" }}>
            <button type="button" className="secondary compact" onClick={() => back()} style={{ minHeight: "36px" }}>
              <ArrowLeft size={16} /> Back
            </button>
            <h1 style={{ fontSize: "1.2rem", margin: 0, letterSpacing: "-0.02em", flex: 1, textAlign: "center" }}>
              Measurement Trends
            </h1>
            <button type="button" className="compact" onClick={() => push("log")} style={{ minHeight: "36px" }}>
              <Plus size={15} /> Log
            </button>
          </div>
        </div>
        {trendMetric === "waist" && <AiInsightNote insight={waistInsight} />}
        <TrendChart key={trendMetric ?? "auto"} initialMetric={trendMetric} readings={readings} weights={weightReadings} today={today} units={settings.units} height={waistGuide ? settings.heightCm : null} />
      </>
    );
  }

  if (page === "log") {
    return (
      <>
        <div className="page-header sticky-subpage-header" style={{ marginBottom: ".2rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: ".6rem", width: "100%", justifyContent: "space-between" }}>
            <button type="button" className="secondary compact" onClick={() => back()} style={{ minHeight: "36px" }}>
              <ArrowLeft size={16} /> Back
            </button>
            <h1 style={{ fontSize: "1.2rem", margin: 0, letterSpacing: "-0.02em", flex: 1, textAlign: "center" }}>
              Log Measurement
            </h1>
            <div style={{ minWidth: "56px" }} />
          </div>
        </div>

        <form className="card" key={date + JSON.stringify(selected)} onSubmit={submitLog} method="post" style={{ display: "grid", gap: ".75rem" }}>
          <label>
            Date
            <input
              type="date"
              required
              value={date}
              max={today}
              onChange={(e) => {
                if (e.target.value) setDate(e.target.value);
              }}
            />
          </label>
          <div className="input-grid">
            {metrics.map((metric) => {
              const value = readingsFor(selected, metric)[0]?.value;
              return (
                <label key={metric.key}>
                  {metric.label} ({displayUnit(metric, settings.units)})
                  <input
                    name={metric.key}
                    inputMode="decimal"
                    placeholder="—"
                    defaultValue={
                      value == null ? "" : String(Number(displayValue(value, metric, settings.units).toFixed(4)))
                    }
                  />
                </label>
              );
            })}
          </div>
          <label>
            Notes
            <input
              name="note"
              type="text"
              placeholder="Optional note (e.g. morning fasted)"
              defaultValue={selected.find((r) => r.note)?.note ?? ""}
            />
          </label>
          {localMsg && <p role="alert" style={{ color: "var(--danger-fg)", fontSize: ".82rem", margin: 0 }}>{localMsg}</p>}
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save measurements"}
          </Button>
        </form>

        {recentDates.length > 0 && (
          <section className="card" style={{ display: "grid", gap: ".2rem" }}>
            <h2 style={{ fontSize: "1rem", margin: "0 0 .25rem" }}>Recent Entries</h2>
            {recentDates.map((d) => {
              const dayReadings = readings.filter((r) => r.date === d);
              return (
                <button
                  key={d}
                  type="button"
                  className="compact-row-btn"
                  onClick={() => setDate(d)}
                >
                  <div>
                    <strong className="num" style={{ fontSize: ".86rem" }}>{d}</strong>
                    <div style={{ fontSize: ".74rem", color: "var(--muted)" }}>
                      {dayReadings
                        .slice(0, 3)
                        .map((r) => {
                          const m = metrics.find((x) => x.key === r.metric);
                          return m ? `${m.label}: ${readout(r.value, m, settings.units)} ${displayUnit(m, settings.units)}` : "";
                        })
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <ChevronRight size={15} style={{ color: "var(--muted)" }} />
                </button>
              );
            })}
          </section>
        )}
      </>
    );
  }

  const cards: Record<string, ReactNode> = {
    weight: (
      <button type="button" className="card card-interactive body-metric-tile" onClick={() => onOpenTrends("weight")}
        aria-label={hasWeightInsight ? "Weight details, insight available" : undefined}>
        <div className="split-row">
          <span className="eyebrow metric-tile-label">Weight{hasWeightInsight && <InsightDot />}</span>
          <ChevronRight size={14} style={{ color: "var(--muted)" }} />
        </div>
        <div className="body-metric-val num">
          {latestWeightKg != null ? numFmt.format(displayValue(latestWeightKg, weightMetric, settings.units)) : "—"}{" "}
          <small>{displayUnit(weightMetric, settings.units)}</small>
        </div>
        <div className="body-metric-sub">
          <span>7d {readout(weightSummary.weekly, weightMetric, settings.units)}</span>
          {weightSparkPath ? (
            <svg width="56" height="16" viewBox="0 0 130 34" aria-hidden="true">
              <path fill="none" stroke="var(--accent)" strokeWidth="3.5" strokeLinecap="round" d={weightSparkPath} />
            </svg>
          ) : (
            <TrendingUp size={12} />
          )}
        </div>
      </button>
    ),
    ratios: (
      <section className="card" style={{ display: "grid", gap: ".45rem" }} aria-label="Body insights">
        <div className="split-row">
          <span className="eyebrow">Ratios &amp; Recomp</span>
          <button type="button" className="silk-chip-btn" onClick={() => push("trends")}>
            <TrendingUp size={12} /> All charts
          </button>
        </div>
        <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
          <div className="energy-cell"><span>Waist/Height</span><strong className="num">{ratio(waist, settings.heightCm)}</strong></div>
          <div className="energy-cell"><span>Arm/Waist</span><strong className="num">{ratio(left == null || right == null ? undefined : (left + right) / 2, waist)}</strong></div>
          <div className="energy-cell"><span>4-Wk Trend</span><strong style={{ fontSize: ".8rem" }}>{recomp(readings, today)}</strong></div>
        </div>
        {waistGuide && <details className="training-guide-explanation">
          <summary><InsightBadge {...waistGuide} /></summary>
          <p>Waist-to-height compares your waist measurement with your height. NICE uses 0.50 as the start of a higher reference band for adults with BMI below 35. Measure at the same point each time to compare your trend.</p>
          <a href={metricReferences.waist} target="_blank" rel="noreferrer">NICE waist-to-height guidance</a>
        </details>}
      </section>
    ),
    physique: (
      <button type="button" className="card card-interactive" onClick={() => push("physique")} style={{ padding: ".72rem .85rem" }}>
        <div className="split-row">
          <div style={{ display: "flex", alignItems: "center", gap: ".6rem" }}>
            <span className="brand-badge" style={{ width: 34, height: 34, borderRadius: 10 }}>
              <Camera size={16} />
            </span>
            <div>
              <strong style={{ fontSize: ".9rem" }}>Physique Check-in &amp; Timelapse</strong>
              <div style={{ fontSize: ".73rem", color: "var(--muted)" }}>Encrypted progress photos &amp; timelapse</div>
            </div>
          </div>
          <ChevronRight size={16} style={{ color: "var(--muted)" }} />
        </div>
      </button>
    ),
    healthspan: showBiologicalAge && dayPulse && (
      <section className="card" style={{ display: "grid", gap: ".55rem" }} aria-label="Biological Age and Healthspan">
        <div className="split-row">
          <span className="eyebrow">Biological Age &amp; Healthspan</span>
          {dayPulse.biologicalAge.deltaYears != null && (
            <span
              className={`pill num ${dayPulse.biologicalAge.deltaYears <= 0 ? "teal-soft" : "amber-soft"}`}
            >
              {dayPulse.biologicalAge.deltaYears <= 0
                ? `${Math.abs(dayPulse.biologicalAge.deltaYears).toFixed(1)} yrs younger`
                : `+${dayPulse.biologicalAge.deltaYears.toFixed(1)} yrs`}
            </span>
          )}
        </div>

        {dayPulse.biologicalAge.status === "needs_profile" ? (
          <div className="bevel-awaiting-strip">
            <span>Add Birth Date &amp; Sex in Settings to unlock Biological Age &amp; VO₂ percentile.</span>
            {onOpenSettings && (
              <button
                type="button"
                className="secondary compact"
                style={{ minHeight: "30px", fontSize: ".74rem" }}
                onClick={onOpenSettings}
              >
                Open Settings
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
              <div className="energy-cell">
                <span>Biological Age</span>
                <strong className="num" style={{ color: "var(--recovery-color)" }}>
                  {dayPulse.biologicalAge.biologicalAge != null
                    ? `${dayPulse.biologicalAge.biologicalAge.toFixed(1)}y`
                    : "—"}
                </strong>
              </div>
              <div className="energy-cell">
                <span>Pace of Aging</span>
                <strong className="num">
                  {dayPulse.biologicalAge.paceOfAging != null
                    ? `${dayPulse.biologicalAge.paceOfAging.toFixed(2)}x`
                    : "—"}
                </strong>
              </div>
              <div className="energy-cell">
                <span>VO₂ Percentile</span>
                <strong className="num" style={{ color: "var(--accent)" }}>
                  {dayPulse.fitnessLevel.percentile != null
                    ? formatFitnessPercentile(dayPulse.fitnessLevel)
                    : "—"}
                </strong>
              </div>
            </div>

            {(dayPulse.fitnessLevel.category || latestVo2Max != null) && (
              <div style={{ fontSize: ".76rem", color: "var(--muted)" }}>
                Cardio Fitness:{" "}
                <strong style={{ color: "var(--text)", textTransform: "capitalize" }}>
                  {dayPulse.fitnessLevel.category ?? "Recorded"}
                </strong>
                {latestVo2Max != null ? ` (${Number(latestVo2Max.toFixed(1))} ml/kg/min` : ""}
                {vo2Record?.source ? ` · ${formatSourceLabel(vo2Record.source)} ${vo2Record.day})` : latestVo2Max != null ? ")" : ""}
              </div>
            )}

            {dayPulse.biologicalAge.status === "provisional" && (
              <div style={{ fontSize: ".74rem", color: "var(--muted)" }}>
                Early estimate ({dayPulse.biologicalAge.activeDays}d synced) — stabilizes after 20+ days.
              </div>
            )}

            {dayPulse.biologicalAge.contributors.length > 0 && (
              <>
                <button
                  type="button"
                  className="secondary compact"
                  style={{ minHeight: "32px", fontSize: ".74rem" }}
                  onClick={() => setBioExpanded((v) => !v)}
                >
                  {bioExpanded ? "Hide factor breakdown" : `View ${dayPulse.biologicalAge.contributors.length} healthspan factors`}
                </button>
                {bioExpanded && (
                  <div style={{ display: "grid", gap: ".3rem" }}>
                    {dayPulse.biologicalAge.contributors.map((c) => (
                      <div key={c.key} className="split-row" style={{ fontSize: ".78rem" }}>
                        <span>
                          <strong>{c.label}</strong>{" "}
                          <span style={{ color: "var(--muted)" }}>({c.valueText})</span>
                        </span>
                        <span className={`pill num ${c.deltaYears <= 0 ? "teal-soft" : "amber-soft"}`}>
                          {c.deltaYears > 0 ? `+${c.deltaYears}` : c.deltaYears} y
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </section>
    ),
  };
  for (const metric of metrics) {
    if (metric.key === "weight") continue;
    const { latest, change, weekly } = summary(readingsFor(readings, metric), today);
    cards[metric.key] = (
      <button
        type="button"
        className="card card-interactive body-metric-tile"
        key={metric.key}
        onClick={() => { setTrendMetric(metric.key); push("trends"); }}
      >
        <div className="split-row">
          <span className="eyebrow metric-tile-label">{metric.label}{metric.key === "waist" && waistInsight && <InsightDot />}</span>
          <ChevronRight size={14} style={{ color: "var(--muted)" }} />
        </div>
        <div className="body-metric-val num">
          {readout(latest?.value, metric, settings.units)}{" "}
          <small>{displayUnit(metric, settings.units)}</small>
        </div>
        <div className="body-metric-sub">
          <span>7d {readout(weekly, metric, settings.units)}</span>
          <span className="num" style={{ fontWeight: 650, color: "var(--text)" }}>
            {change != null && change > 0 ? "+" : ""}{readout(change, metric, settings.units)}
          </span>
        </div>
      </button>
    );
  }
  for (const key of ["bodyfat", "vo2", "resting-hr", "hrv"] as const) {
    const { history } = key === "bodyfat" ? bodyFat : key === "vo2" ? vo2 : getMetric(key);
    const { latest, previous } = history;
    if (!latest) continue;
    const definition = bodyMetricDetails[key];
    const widgetId = key === "bodyfat" ? "body-fat" : key;
    const hasInsight = Boolean(insightForDay(aiInsights, key, today));
    const delta = history.baseline ?? previous?.value;
    const comparison = delta == null ? null : formatMetricChange(latest.value - delta, definition.changeUnit, definition.precision);
    cards[widgetId] = <button type="button" className="card card-interactive body-metric-tile metric-context-tile" data-metric={key}
      aria-label={`${definition.label} details · ${latest.value.toFixed(definition.precision)} ${definition.unit}${hasInsight ? " · Insight available" : ""}`} onClick={() => push(key)}>
      <div className="metric-tile-heading"><span className="eyebrow metric-tile-label">{definition.short}{hasInsight && <InsightDot />}</span><ChevronRight size={14} aria-hidden="true" /></div>
      <div className="body-metric-val num">{latest.value.toFixed(definition.precision)} <small>{definition.unit}</small></div>
      <span className="body-metric-sub">{comparison ? `${comparison} · vs ${history.baseline != null ? "typical" : "last"}` : "Latest reading"}</span>
    </button>;
  }
  const isWideWidget = (id: string) => id === "ratios" || id === "physique" || id === "healthspan";
  const visible = widgets.filter(({ id, visible }) => visible && cards[id]);

  if (page === "widgets") {
    return <WidgetEditor title="Body" catalog={bodyWidgets} initial={widgets} previews={cards} grid isWide={isWideWidget}
      defaults={widgetDefaults} onSave={onSaveWidgets} onBack={back} />;
  }

  return (
    <>
      <div className="page-header" style={{ marginBottom: ".1rem" }}>
        <div className="page-header-title">
          <h1 style={{ fontSize: "1.45rem", letterSpacing: "-0.03em" }}>Body</h1>
        </div>
        <div className="header-actions">
          <button type="button" className="compact" onClick={() => push("log")}>
            <Plus size={15} /> Log
          </button>
        </div>
      </div>

      {bodyInsight && <AiInsightNote insight={bodyInsight} onOpen={() => {
        if (bodyInsight.topic === "weight") onOpenTrends("weight");
        else if (bodyInsight.topic === "waist") { setTrendMetric("waist"); push("trends"); }
        else push(bodyInsight.topic);
      }} />}

      {visible.length > 0 ? (
        <div className="body-metric-grid" aria-label="Body widgets">
          {visible.map(({ id }) => (
            <div key={id} className={isWideWidget(id) ? "body-widget-wide" : undefined}>
              {cards[id]}
            </div>
          ))}
        </div>
      ) : <p className="empty">Choose the measurements you want to see in Edit widgets.</p>}
      <EditWidgetsButton onClick={() => push("widgets")} />
    </>
  );
}
