"use client";

import {
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Flag,
  Plus,
  Printer,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { InsightNote } from "./metric-insight";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AI_ANALYSIS_TEMPLATES,
  buildAiJsonExport,
  buildAiLaunchUrl,
  buildAiPrompt,
  buildCompactTextSummary,
  buildWorkoutCsv,
  formatDistanceKm,
  formatDurationClock,
  formatPaceMinPerKm,
  formatSpeedKmh,
  MARKER_CATEGORY_META,
  type AiAnalysisTemplate,
  type WorkoutAthleteNotes,
  type WorkoutMarkerCategory,
  type WorkoutMarkerItem,
  type WorkoutReportPayload,
} from "../lib/workout-export";

interface WorkoutReportViewProps {
  mode: "owner" | "public";
  report: WorkoutReportPayload;
  publicToken?: string;
  onRefreshTelemetry?: () => Promise<void>;
  refreshingTelemetry?: boolean;
  onSaveNotes?: (notes: WorkoutAthleteNotes) => Promise<void>;
  onAddMarker?: (input: {
    offsetSeconds: number;
    distanceMeters: number | null;
    category: WorkoutMarkerCategory;
    note: string;
    discomfortSeverity: number | null;
  }) => Promise<WorkoutMarkerItem | null>;
  onDeleteMarker?: (markerId: string) => Promise<boolean>;
}

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const tooltipStyle = {
  background: "var(--surface-raised)",
  border: "1px solid var(--border-strong)",
  borderRadius: 12,
  color: "var(--text)",
};

export function WorkoutReportView({
  mode,
  report,
  publicToken,
  onRefreshTelemetry,
  refreshingTelemetry = false,
  onSaveNotes,
  onAddMarker,
  onDeleteMarker,
}: WorkoutReportViewProps) {
  const [xAxisMode, setXAxisMode] = useState<"time" | "distance">("time");
  const [aiTemplate, setAiTemplate] = useState<AiAnalysisTemplate["id"]>("general");
  const [aiCustom, setAiCustom] = useState("");
  const [aiMsg, setAiMsg] = useState("");

  // Marker composer state (owner)
  const markerComposerRef = useRef<HTMLDivElement>(null);
  const [markerComposerOpen, setMarkerComposerOpen] = useState(false);
  const [markerOffsetSec, setMarkerOffsetSec] = useState(0);
  const [markerDistanceM, setMarkerDistanceM] = useState<number | null>(null);
  const [markerCategory, setMarkerCategory] = useState<WorkoutMarkerCategory>("custom");
  const [markerSeverity, setMarkerSeverity] = useState<string>("");
  const [markerNote, setMarkerNote] = useState("");
  const [markerBusy, setMarkerBusy] = useState(false);

  // Notes editor state (owner)
  const [notesOpen, setNotesOpen] = useState(false);
  const [rpeInput, setRpeInput] = useState(report.notes?.rpe != null ? String(report.notes.rpe) : "");
  const [fatigueInput, setFatigueInput] = useState(report.notes?.fatigue != null ? String(report.notes.fatigue) : "");
  const [terrainInput, setTerrainInput] = useState(report.notes?.terrain ?? "");
  const [weatherInput, setWeatherInput] = useState(report.notes?.weather ?? "");
  const [notesInput, setNotesInput] = useState(report.notes?.notes ?? "");
  const [notesBusy, setNotesBusy] = useState(false);
  const [notesMsg, setNotesMsg] = useState("");

  useEffect(() => {
    setNotesOpen(false);
    setNotesMsg("");
    setRpeInput(report.notes?.rpe != null ? String(report.notes.rpe) : "");
    setFatigueInput(report.notes?.fatigue != null ? String(report.notes.fatigue) : "");
    setTerrainInput(report.notes?.terrain ?? "");
    setWeatherInput(report.notes?.weather ?? "");
    setNotesInput(report.notes?.notes ?? "");
  }, [report.metadata.sessionId, report.notes?.rpe, report.notes?.fatigue, report.notes?.terrain, report.notes?.weather, report.notes?.notes]);

  const hasDistanceSeries = useMemo(
    () => report.samples.some((pt) => pt.distanceMeters != null && pt.distanceMeters > 0),
    [report.samples],
  );
  const effectiveXMode = xAxisMode === "distance" && hasDistanceSeries ? "distance" : "time";

  const chartData = useMemo(
    () =>
      report.samples.map((pt) => ({
        xKey: effectiveXMode === "distance" && pt.distanceMeters != null
          ? `${(pt.distanceMeters / 1000).toFixed(2)} km`
          : formatDurationClock(pt.offsetSeconds),
        offsetSeconds: pt.offsetSeconds,
        distanceMeters: pt.distanceMeters,
        hrBpm: pt.hrBpm,
        speedKmh: pt.speedMps != null ? Math.round(pt.speedMps * 3.6 * 10) / 10 : null,
        paceMinPerKm: pt.paceSecPerKm != null ? Math.round((pt.paceSecPerKm / 60) * 100) / 100 : null,
        cadenceSpm: pt.cadenceSpm != null ? Math.round(pt.cadenceSpm) : null,
      })),
    [report.samples, effectiveXMode],
  );

  const hasHrStream = chartData.some((d) => d.hrBpm != null);
  const hasPaceOrSpeedStream = chartData.some((d) =>
    report.metadata.sportKind === "cycling" ? d.speedKmh != null : d.paceMinPerKm != null,
  );
  const hasCadenceStream = chartData.some((d) => d.cadenceSpm != null);

  const maxOffsetSeconds = useMemo(() => {
    const raw =
      report.summary.elapsedTimeSeconds
      ?? report.summary.movingTimeSeconds
      ?? chartData[chartData.length - 1]?.offsetSeconds
      ?? 3600;
    return Math.max(1, Math.round(raw));
  }, [report.summary.elapsedTimeSeconds, report.summary.movingTimeSeconds, chartData]);

  function findClosestChartPoint(targetSec: number) {
    if (chartData.length === 0) return null;
    let closest = chartData[0];
    let bestDiff = Math.abs(closest.offsetSeconds - targetSec);
    for (const pt of chartData) {
      const diff = Math.abs(pt.offsetSeconds - targetSec);
      if (diff < bestDiff) {
        bestDiff = diff;
        closest = pt;
      }
    }
    return closest;
  }

  function setClampedMarkerOffset(rawSec: number, explicitDistanceM?: number | null) {
    const clamped = Math.max(0, Math.min(maxOffsetSeconds, Math.round(rawSec)));
    setMarkerOffsetSec(clamped);
    if (explicitDistanceM !== undefined) {
      setMarkerDistanceM(explicitDistanceM);
    } else if (hasDistanceSeries) {
      setMarkerDistanceM(findClosestChartPoint(clamped)?.distanceMeters ?? null);
    } else {
      setMarkerDistanceM(null);
    }
  }

  function selectChartPoint(state: unknown) {
    if (mode !== "owner" || !onAddMarker || !state || typeof state !== "object") return;
    const sObj = state as {
      activePayload?: { payload?: { offsetSeconds?: number; distanceMeters?: number | null } }[];
      activeTooltipIndex?: number;
      activeLabel?: string;
    };
    const payload =
      sObj.activePayload?.[0]?.payload
      ?? (typeof sObj.activeTooltipIndex === "number" ? chartData[sObj.activeTooltipIndex] : undefined)
      ?? (sObj.activeLabel ? chartData.find((pt) => pt.xKey === sObj.activeLabel) : undefined);
    if (!payload || payload.offsetSeconds == null) return;
    setClampedMarkerOffset(payload.offsetSeconds, payload.distanceMeters ?? null);
    setMarkerComposerOpen(true);
    requestAnimationFrame(() => {
      markerComposerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  async function submitMarker() {
    if (!onAddMarker) return;
    setMarkerBusy(true);
    try {
      const sev =
        markerCategory === "knee_discomfort" && markerSeverity.trim() !== ""
          ? Math.min(10, Math.max(0, Math.round(Number(markerSeverity))))
          : null;
      const saved = await onAddMarker({
        offsetSeconds: Math.max(0, Math.min(maxOffsetSeconds, Math.round(markerOffsetSec))),
        distanceMeters: markerDistanceM,
        category: markerCategory,
        note: markerNote.trim(),
        discomfortSeverity: sev,
      });
      if (saved) {
        setMarkerNote("");
        setMarkerSeverity("");
        setMarkerComposerOpen(false);
      }
    } finally {
      setMarkerBusy(false);
    }
  }

  async function submitNotes() {
    if (!onSaveNotes) return;
    setNotesBusy(true);
    setNotesMsg("");
    try {
      await onSaveNotes({
        rpe: rpeInput ? Math.min(10, Math.max(1, Math.round(Number(rpeInput)))) : null,
        fatigue: fatigueInput ? Math.min(10, Math.max(1, Math.round(Number(fatigueInput)))) : null,
        terrain: terrainInput.trim(),
        weather: weatherInput.trim(),
        notes: notesInput.trim(),
      });
      setNotesMsg("Saved");
      setNotesOpen(false);
    } finally {
      setNotesBusy(false);
    }
  }

  const s = report.summary;
  const overviewCards: { label: string; value: string; accent?: string }[] = [];
  if (s.distanceMeters != null) overviewCards.push({ label: "Distance", value: formatDistanceKm(s.distanceMeters), accent: "var(--accent)" });
  if (s.movingTimeSeconds != null) overviewCards.push({ label: "Moving Time", value: formatDurationClock(s.movingTimeSeconds) });
  if (s.pausedTimeSeconds != null && s.pausedTimeSeconds > 0) {
    overviewCards.push({ label: "Elapsed / Paused", value: `${formatDurationClock(s.elapsedTimeSeconds)} · ${formatDurationClock(s.pausedTimeSeconds)} paused` });
  }
  if (report.metadata.sportKind === "cycling" && s.avgSpeedMps != null) {
    overviewCards.push({ label: "Avg Speed", value: formatSpeedKmh(s.avgSpeedMps), accent: "var(--amber)" });
  } else if (s.avgPaceSecPerKm != null) {
    overviewCards.push({ label: "Avg Pace", value: formatPaceMinPerKm(s.avgPaceSecPerKm), accent: "var(--amber)" });
  }
  if (s.avgHrBpm != null) overviewCards.push({ label: "Avg HR", value: `${s.avgHrBpm} bpm`, accent: "var(--danger-fg)" });
  if (s.maxHrBpm != null) overviewCards.push({ label: "Max HR", value: `${Math.round(s.maxHrBpm)} bpm`, accent: "var(--danger-fg)" });
  if (s.elevationGainMeters != null) overviewCards.push({ label: "Elevation Gain", value: `${Math.round(s.elevationGainMeters)} m`, accent: "var(--teal)" });
  if (s.avgCadenceSpm != null) overviewCards.push({ label: "Avg Cadence", value: `${Math.round(s.avgCadenceSpm)} spm`, accent: "var(--purple)" });
  if (s.avgStrideLengthM != null) overviewCards.push({ label: "Stride Length", value: `${s.avgStrideLengthM.toFixed(2)} m` });
  if (s.avgVerticalOscillationMm != null) overviewCards.push({ label: "Vert. Oscillation", value: `${s.avgVerticalOscillationMm.toFixed(1)} mm` });
  if (s.avgGroundContactMs != null) overviewCards.push({ label: "Ground Contact", value: `${Math.round(s.avgGroundContactMs)} ms` });
  if (s.caloriesKcal != null) overviewCards.push({ label: "Calories", value: `${Math.round(s.caloriesKcal)} kcal` });

  const promptText = useMemo(
    () => buildAiPrompt(aiTemplate, aiCustom, report),
    [aiTemplate, aiCustom, report],
  );
  const filenameBase = `fitnesstrackr-${report.metadata.day}-${report.metadata.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 32)}`;

  // Precompute marker xKeys that exist cleanly on the current xAxis
  const markerLines = useMemo(() => {
    if (chartData.length === 0 || report.markers.length === 0) return [];
    return report.markers.map((mk) => {
      let closest = chartData[0];
      let bestDiff = Infinity;
      for (const pt of chartData) {
        const diff = Math.abs(pt.offsetSeconds - mk.offsetSeconds);
        if (diff < bestDiff) {
          bestDiff = diff;
          closest = pt;
        }
      }
      const meta = MARKER_CATEGORY_META[mk.category] ?? MARKER_CATEGORY_META.custom;
      return { id: mk.id, xKey: closest.xKey, color: meta.color, label: meta.label };
    });
  }, [chartData, report.markers]);

  const previewMarkerXKey = useMemo(() => {
    if (mode !== "owner" || !markerComposerOpen || chartData.length === 0) return null;
    let closest = chartData[0];
    let bestDiff = Math.abs(closest.offsetSeconds - markerOffsetSec);
    for (const pt of chartData) {
      const diff = Math.abs(pt.offsetSeconds - markerOffsetSec);
      if (diff < bestDiff) {
        bestDiff = diff;
        closest = pt;
      }
    }
    return closest.xKey;
  }, [mode, markerComposerOpen, chartData, markerOffsetSec]);

  // Decompose marker offset and workout max duration for Apple-style drum selector
  const hasHoursDrum = maxOffsetSeconds >= 3600;
  const maxHours = Math.floor(maxOffsetSeconds / 3600);
  const maxMinutes = hasHoursDrum
    ? Math.floor((maxOffsetSeconds % 3600) / 60)
    : Math.floor(maxOffsetSeconds / 60);
  const maxSeconds = maxOffsetSeconds % 60;

  const safeOffset = Math.max(0, Math.min(maxOffsetSeconds, markerOffsetSec));
  const selHours = hasHoursDrum ? Math.floor(safeOffset / 3600) : 0;
  const selMinutes = hasHoursDrum
    ? Math.floor((safeOffset % 3600) / 60)
    : Math.floor(safeOffset / 60);
  const selSeconds = safeOffset % 60;

  const minuteLimit = selHours === maxHours ? maxMinutes : 59;
  const secondLimit = selHours === maxHours && selMinutes === maxMinutes ? maxSeconds : 59;

  const combinedAiText = `${promptText}\n\n${buildCompactTextSummary(report)}`;

  const showElevCol = report.splits.some((sp) => sp.elevationGainMeters != null);
  const showHrCol = report.splits.some((sp) => sp.avgHrBpm != null);
  const showCadCol = report.splits.some((sp) => sp.avgCadenceSpm != null);

  return (
    <div className="workout-report-stack">
      {/* 1. Activity Overview */}
      <section className="card" style={{ display: "grid", gap: ".75rem" }}>
        <div className="split-row" style={{ flexWrap: "wrap", gap: ".45rem" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: ".4rem", flexWrap: "wrap" }}>
            <span className="pill accent-soft" style={{ textTransform: "capitalize" }}>{report.metadata.sportKind}</span>
            <span className="pill">{report.metadata.sourceLabel}</span>
            <span style={{ fontSize: ".78rem", color: "var(--muted)" }}>{report.metadata.day}</span>
          </div>
          {mode === "owner" && report.metadata.source === "google" && onRefreshTelemetry && (
            <button
              type="button"
              className="btn-cyan compact"
              disabled={refreshingTelemetry}
              onClick={() => void onRefreshTelemetry()}
            >
              <RefreshCw size={13} className={refreshingTelemetry ? "spin" : undefined} />
              {refreshingTelemetry ? "Syncing…" : "Refresh telemetry"}
            </button>
          )}
        </div>

        {overviewCards.length > 0 ? (
          <div className="workout-stat-grid">
            {overviewCards.map((c) => (
              <div key={c.label} className="energy-cell">
                <span>{c.label}</span>
                <strong className="num" style={c.accent ? { color: c.accent } : undefined}>{c.value}</strong>
              </div>
            ))}
          </div>
        ) : (
          <p className="empty">Summary metrics were hidden or unavailable for this session.</p>
        )}
        {mode === "owner" && report.metadata.sportKind === "running" && s.pausedTimeSeconds != null &&
          s.elapsedTimeSeconds != null && s.elapsedTimeSeconds > 0 && s.pausedTimeSeconds / s.elapsedTimeSeconds >= .15 && (
          <InsightNote insight={{ title: "Pauses made up part of this run", tone: "neutral",
            detail: `You paused for ${formatDurationClock(s.pausedTimeSeconds)}. Use moving pace to compare the running itself, and elapsed time to compare the whole outing.` }} />
        )}
      </section>

      {/* 2. Synchronised Performance Graphs */}
      {(hasHrStream || hasPaceOrSpeedStream || hasCadenceStream) && (
        <section className="card" style={{ display: "grid", gap: ".85rem" }}>
          <div className="split-row" style={{ flexWrap: "wrap", gap: ".45rem" }}>
            <div>
              <span className="eyebrow">Performance Timeline</span>
              {mode === "owner" && onAddMarker && (
                <p style={{ fontSize: ".72rem", margin: ".1rem 0 0" }}>Tap any point on a graph to place an event marker.</p>
              )}
            </div>
            {hasDistanceSeries && (
              <div className="silk-theme-seg" role="group" aria-label="Chart X-axis">
                <button type="button" className={effectiveXMode === "time" ? "is-active" : undefined} onClick={() => setXAxisMode("time")}>
                  By Time
                </button>
                <button type="button" className={effectiveXMode === "distance" ? "is-active" : undefined} onClick={() => setXAxisMode("distance")}>
                  By Distance
                </button>
              </div>
            )}
          </div>

          {hasPaceOrSpeedStream && (
            <div>
              <span className="eyebrow" style={{ color: "var(--amber)" }}>
                {report.metadata.sportKind === "cycling" ? "Speed (km/h)" : "Pace (min/km)"}
              </span>
              <div className="chart" style={{ height: 170, marginTop: ".3rem" }}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={chartData}
                    syncId="ft-workout"
                    onClick={selectChartPoint}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="xKey" tick={{ fontSize: 10, fill: "var(--muted)" }} minTickGap={26} />
                    <YAxis
                      tick={{ fontSize: 10, fill: "var(--muted)" }}
                      width={36}
                      reversed={report.metadata.sportKind !== "cycling"}
                    />
                    <Tooltip contentStyle={tooltipStyle} />
                    {markerLines.map((m) => (
                      <ReferenceLine key={m.id} x={m.xKey} stroke={m.color} strokeDasharray="3 3" />
                    ))}
                    {previewMarkerXKey && (
                      <ReferenceLine x={previewMarkerXKey} stroke="#f97316" strokeWidth={2} />
                    )}
                    <Area
                      type="monotone"
                      dataKey={report.metadata.sportKind === "cycling" ? "speedKmh" : "paceMinPerKm"}
                      name={report.metadata.sportKind === "cycling" ? "Speed (km/h)" : "Pace (min/km)"}
                      stroke="#f97316"
                      fill="rgba(249, 115, 22, 0.16)"
                      strokeWidth={2}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {hasHrStream && (
            <div>
              <span className="eyebrow" style={{ color: "var(--danger-fg)" }}>Heart Rate (bpm)</span>
              <div className="chart" style={{ height: 165, marginTop: ".3rem" }}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} syncId="ft-workout" onClick={selectChartPoint}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="xKey" tick={{ fontSize: 10, fill: "var(--muted)" }} minTickGap={26} />
                    <YAxis domain={["dataMin - 8", "dataMax + 8"]} tick={{ fontSize: 10, fill: "var(--muted)" }} width={36} />
                    <Tooltip contentStyle={tooltipStyle} />
                    {markerLines.map((m) => (
                      <ReferenceLine key={m.id} x={m.xKey} stroke={m.color} strokeDasharray="3 3" />
                    ))}
                    {previewMarkerXKey && (
                      <ReferenceLine x={previewMarkerXKey} stroke="#f97316" strokeWidth={2} />
                    )}
                    <Area
                      type="monotone"
                      dataKey="hrBpm"
                      name="Heart Rate (bpm)"
                      stroke="#ef4444"
                      fill="rgba(239, 68, 68, 0.16)"
                      strokeWidth={2}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {hasCadenceStream && (
            <div>
              <span className="eyebrow" style={{ color: "var(--purple)" }}>Step Cadence (spm)</span>
              <div className="chart" style={{ height: 150, marginTop: ".3rem" }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} syncId="ft-workout" onClick={selectChartPoint}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="xKey" tick={{ fontSize: 10, fill: "var(--muted)" }} minTickGap={26} />
                    <YAxis domain={["auto", "auto"]} tick={{ fontSize: 10, fill: "var(--muted)" }} width={36} />
                    <Tooltip contentStyle={tooltipStyle} />
                    {markerLines.map((m) => (
                      <ReferenceLine key={m.id} x={m.xKey} stroke={m.color} strokeDasharray="3 3" />
                    ))}
                    {previewMarkerXKey && (
                      <ReferenceLine x={previewMarkerXKey} stroke="#f97316" strokeWidth={2} />
                    )}
                    <Line
                      type="monotone"
                      dataKey="cadenceSpm"
                      name="Cadence (spm)"
                      stroke="#8b5cf6"
                      strokeWidth={2}
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </section>
      )}

      {/* 3. HR Zone Distribution */}
      {report.hrZones.length > 0 && (
        <section className="card" style={{ display: "grid", gap: ".55rem" }}>
          <span className="eyebrow">Heart Rate Zones</span>
          <div style={{ display: "grid", gap: ".45rem" }}>
            {report.hrZones.map((z) => {
              const barColor =
                z.zone === 5 ? "#ef4444" : z.zone === 4 ? "#f97316" : z.zone === 3 ? "#10b981" : z.zone === 2 ? "#06b6d4" : "#6366f1";
              return (
                <div key={z.zone} style={{ display: "grid", gap: ".18rem" }}>
                  <div className="split-row" style={{ fontSize: ".78rem" }}>
                    <span>
                      <strong>Z{z.zone}</strong> · {z.label}{" "}
                      <span style={{ color: "var(--muted)" }}>({z.minBpm}–{z.maxBpm} bpm)</span>
                    </span>
                    <strong className="num">{z.minutes.toFixed(1)}m · {z.pct}%</strong>
                  </div>
                  <div className="strain-split-bar">
                    <i style={{ width: `${Math.min(100, z.pct)}%`, background: barColor }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. Splits Table */}
      {report.splits.length > 0 && (
        <section className="card" style={{ display: "grid", gap: ".55rem" }}>
          <div className="split-row">
            <span className="eyebrow">Splits ({report.splits.length})</span>
            {report.splits.some((sp) => sp.provenance === "derived") && (
              <span className="pill accent-soft">Derived from samples</span>
            )}
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="workout-splits-table">
              <thead>
                <tr>
                  <th>Split</th>
                  <th>Dist</th>
                  <th>Time</th>
                  <th>{report.metadata.sportKind === "cycling" ? "Speed" : "Pace"}</th>
                  {showHrCol && <th>Avg HR</th>}
                  {showCadCol && <th>Cad</th>}
                  {showElevCol && <th>Elev</th>}
                </tr>
              </thead>
              <tbody>
                {report.splits.map((sp) => (
                  <tr key={sp.index}>
                    <td className="num">
                      {sp.index}
                      {sp.splitType === "PARTIAL_FINAL" ? "*" : ""}
                    </td>
                    <td className="num">{formatDistanceKm(sp.distanceMeters)}</td>
                    <td className="num">{formatDurationClock(sp.activeDurationSeconds ?? sp.durationSeconds)}</td>
                    <td className="num" style={{ color: "var(--amber)", fontWeight: 650 }}>
                      {report.metadata.sportKind === "cycling"
                        ? formatSpeedKmh(sp.avgSpeedMps)
                        : formatPaceMinPerKm(sp.avgPaceSecPerKm)}
                    </td>
                    {showHrCol && <td className="num">{sp.avgHrBpm != null ? `${Math.round(sp.avgHrBpm)}` : "—"}</td>}
                    {showCadCol && <td className="num">{sp.avgCadenceSpm != null ? `${Math.round(sp.avgCadenceSpm)}` : "—"}</td>}
                    {showElevCol && <td className="num">{sp.elevationGainMeters != null ? `+${Math.round(sp.elevationGainMeters)}m` : "—"}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 5. Workout Event Markers */}
      {(mode === "owner" || report.markers.length > 0) && (
        <section className="card" style={{ display: "grid", gap: ".65rem" }}>
          <div className="split-row">
            <span className="eyebrow" style={{ display: "inline-flex", alignItems: "center", gap: ".35rem" }}>
              <Flag size={13} style={{ color: "var(--amber)" }} /> Workout Event Markers
            </span>
            {mode === "owner" && onAddMarker && (
              <button
                type="button"
                className="btn-amber compact"
                onClick={() => setMarkerComposerOpen((v) => !v)}
              >
                <Plus size={14} /> {markerComposerOpen ? "Close" : "Add Marker"}
              </button>
            )}
          </div>

          {mode === "owner" && markerComposerOpen && (
            <div ref={markerComposerRef} className="card" style={{ display: "grid", gap: ".65rem", background: "var(--surface-soft)", boxShadow: "none" }}>
              <div style={{ display: "grid", gap: ".4rem" }}>
                <div className="split-row" style={{ fontSize: ".76rem" }}>
                  <span className="eyebrow">Marker time (00:00 – {formatDurationClock(maxOffsetSeconds)})</span>
                  <strong className="num" style={{ color: "var(--amber)" }}>
                    {formatDurationClock(safeOffset)}
                    {markerDistanceM != null ? ` · ${(markerDistanceM / 1000).toFixed(2)} km` : ""}
                  </strong>
                </div>
                <div className="marker-time-drum" role="group" aria-label="Select marker time">
                  {hasHoursDrum && (
                    <>
                      <label className="marker-drum-col">
                        <span>Hours</span>
                        <select
                          aria-label="Marker hours"
                          value={selHours}
                          onChange={(e) => {
                            const nextH = Number(e.target.value);
                            setClampedMarkerOffset(nextH * 3600 + selMinutes * 60 + selSeconds);
                          }}
                        >
                          {Array.from({ length: maxHours + 1 }, (_, h) => (
                            <option key={h} value={h}>{String(h).padStart(2, "0")}</option>
                          ))}
                        </select>
                      </label>
                      <span className="marker-drum-sep" aria-hidden="true">:</span>
                    </>
                  )}
                  <label className="marker-drum-col">
                    <span>Min</span>
                    <select
                      aria-label="Marker minutes"
                      value={selMinutes}
                      onChange={(e) => {
                        const nextM = Number(e.target.value);
                        setClampedMarkerOffset(selHours * 3600 + nextM * 60 + selSeconds);
                      }}
                    >
                      {Array.from({ length: minuteLimit + 1 }, (_, m) => (
                        <option key={m} value={m}>{String(m).padStart(2, "0")}</option>
                      ))}
                    </select>
                  </label>
                  <span className="marker-drum-sep" aria-hidden="true">:</span>
                  <label className="marker-drum-col">
                    <span>Sec</span>
                    <select
                      aria-label="Marker seconds"
                      value={selSeconds}
                      onChange={(e) => {
                        const nextS = Number(e.target.value);
                        setClampedMarkerOffset(selHours * 3600 + selMinutes * 60 + nextS);
                      }}
                    >
                      {Array.from({ length: secondLimit + 1 }, (_, sVal) => (
                        <option key={sVal} value={sVal}>{String(sVal).padStart(2, "0")}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <input
                  type="range"
                  className="marker-time-slider"
                  aria-label="Marker time scrubber"
                  min={0}
                  max={maxOffsetSeconds}
                  step={1}
                  value={safeOffset}
                  onChange={(e) => setClampedMarkerOffset(Number(e.target.value))}
                />
                <div className="split-row num" style={{ fontSize: ".7rem", color: "var(--muted)" }}>
                  <span>00:00</span>
                  <span>{formatDurationClock(maxOffsetSeconds)}</span>
                </div>
              </div>

              <div className="input-grid">
                <label>
                  Category
                  <select value={markerCategory} onChange={(e) => setMarkerCategory(e.target.value as WorkoutMarkerCategory)}>
                    {Object.entries(MARKER_CATEGORY_META).map(([k, meta]) => (
                      <option key={k} value={k}>{meta.label}</option>
                    ))}
                  </select>
                </label>
                {markerCategory === "knee_discomfort" && (
                  <label>
                    Discomfort severity (0–10)
                    <input
                      type="number"
                      min={0}
                      max={10}
                      placeholder="0–10"
                      value={markerSeverity}
                      onChange={(e) => setMarkerSeverity(e.target.value)}
                    />
                  </label>
                )}
              </div>
              <label>
                Observation note (optional)
                <input
                  type="text"
                  maxLength={500}
                  placeholder="e.g. Right calf tightened after downhill"
                  value={markerNote}
                  onChange={(e) => setMarkerNote(e.target.value)}
                />
              </label>
              <button type="button" className="btn-amber" disabled={markerBusy} onClick={() => void submitMarker()}>
                {markerBusy ? "Saving marker…" : "Save Event Marker"}
              </button>
            </div>
          )}

          {report.markers.length === 0 ? (
            <p style={{ fontSize: ".8rem", margin: 0 }}>
              No event markers yet. Tap any chart point or click Add Marker to annotate splits, walks, or discomfort moments.
            </p>
          ) : (
            <div style={{ display: "grid", gap: ".45rem" }}>
              {report.markers.map((mk) => {
                const meta = MARKER_CATEGORY_META[mk.category] ?? MARKER_CATEGORY_META.custom;
                return (
                  <div key={mk.id} className="list-item" style={{ alignItems: "center", gap: ".5rem" }}>
                    <div style={{ minWidth: 0, display: "grid", gap: ".15rem" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: ".4rem", flexWrap: "wrap" }}>
                        <span className="pill" style={{ background: meta.bg, color: meta.color, borderColor: "transparent" }}>
                          {meta.label}
                        </span>
                        <strong className="num" style={{ fontSize: ".82rem" }}>
                          {formatDurationClock(mk.offsetSeconds)}
                          {mk.distanceMeters != null ? ` · ${(mk.distanceMeters / 1000).toFixed(2)} km` : ""}
                        </strong>
                        {mk.discomfortSeverity != null && (
                          <span className="pill danger-soft">{mk.discomfortSeverity}/10</span>
                        )}
                      </div>
                      {mk.note && <span style={{ fontSize: ".8rem", color: "var(--muted)" }}>{mk.note}</span>}
                    </div>
                    {mode === "owner" && onDeleteMarker && (
                      <button
                        type="button"
                        className="secondary compact"
                        aria-label="Delete marker"
                        onClick={() => void onDeleteMarker(mk.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <p className="metric-provenance" style={{ margin: 0 }}>
            Event markers record athlete-noted observations only and do not diagnose injuries.
          </p>
        </section>
      )}

      {/* 6. Athlete Notes */}
      {(mode === "owner" || report.notes) && (
        <section className="card" style={{ display: "grid", gap: ".6rem" }}>
          {mode === "owner" && onSaveNotes ? (
            <>
              <button
                type="button"
                className="notes-accordion-trigger"
                aria-expanded={notesOpen}
                onClick={() => setNotesOpen((v) => !v)}
              >
                <div style={{ minWidth: 0, display: "grid", gap: ".32rem", textAlign: "left" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: ".4rem", flexWrap: "wrap" }}>
                    <span className="eyebrow">Athlete Context &amp; Notes</span>
                    {notesMsg && (
                      <span className="pill teal-soft" style={{ fontSize: ".68rem" }}>
                        <Check size={11} /> {notesMsg}
                      </span>
                    )}
                  </div>
                  {!notesOpen && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: ".32rem", alignItems: "center" }}>
                      {rpeInput && <span className="pill accent-soft" style={{ fontSize: ".7rem" }}>RPE {rpeInput}/10</span>}
                      {fatigueInput && <span className="pill amber-soft" style={{ fontSize: ".7rem" }}>Fatigue {fatigueInput}/10</span>}
                      {terrainInput.trim() && <span className="pill teal-soft" style={{ fontSize: ".7rem" }}>{terrainInput.trim()}</span>}
                      {weatherInput.trim() && <span className="pill" style={{ fontSize: ".7rem" }}>{weatherInput.trim()}</span>}
                      {notesInput.trim() && (
                        <span style={{ fontSize: ".76rem", color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "100%" }}>
                          {notesInput.trim()}
                        </span>
                      )}
                      {!rpeInput && !fatigueInput && !terrainInput.trim() && !weatherInput.trim() && !notesInput.trim() && (
                        <span style={{ fontSize: ".78rem", color: "var(--muted)" }}>
                          Tap to log RPE, fatigue, terrain, weather or notes
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <ChevronDown size={16} className={`notes-accordion-chevron${notesOpen ? " is-open" : ""}`} />
              </button>

              {notesOpen && (
                <div style={{ display: "grid", gap: ".65rem", paddingTop: ".2rem" }}>
                  <div className="input-grid">
                    <label>
                      RPE (1–10)
                      <input type="number" min={1} max={10} placeholder="e.g. 7" value={rpeInput} onChange={(e) => setRpeInput(e.target.value)} />
                    </label>
                    <label>
                      Fatigue (1–10)
                      <input type="number" min={1} max={10} placeholder="e.g. 5" value={fatigueInput} onChange={(e) => setFatigueInput(e.target.value)} />
                    </label>
                    <label>
                      Terrain
                      <input type="text" maxLength={120} placeholder="e.g. Rolling road" value={terrainInput} onChange={(e) => setTerrainInput(e.target.value)} />
                    </label>
                    <label>
                      Weather
                      <input type="text" maxLength={120} placeholder="e.g. 9°C light rain" value={weatherInput} onChange={(e) => setWeatherInput(e.target.value)} />
                    </label>
                  </div>
                  <label>
                    Notes &amp; observations
                    <textarea
                      rows={3}
                      maxLength={2000}
                      placeholder="Pacing feel, footwear, fuel, discomfort or interruptions…"
                      value={notesInput}
                      onChange={(e) => setNotesInput(e.target.value)}
                    />
                  </label>
                  <div className="split-row" style={{ gap: ".5rem" }}>
                    <button type="button" className="btn-indigo" style={{ flex: 1 }} disabled={notesBusy} onClick={() => void submitNotes()}>
                      {notesBusy ? "Saving…" : "Save Workout Notes"}
                    </button>
                    <button type="button" className="secondary compact" disabled={notesBusy} onClick={() => setNotesOpen(false)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : report.notes && (
            <div style={{ display: "grid", gap: ".5rem" }}>
              <span className="eyebrow">Athlete Context &amp; Notes</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: ".4rem" }}>
                {report.notes.rpe != null && <span className="pill accent-soft">RPE {report.notes.rpe}/10</span>}
                {report.notes.fatigue != null && <span className="pill amber-soft">Fatigue {report.notes.fatigue}/10</span>}
                {report.notes.terrain && <span className="pill teal-soft">{report.notes.terrain}</span>}
                {report.notes.weather && <span className="pill">{report.notes.weather}</span>}
              </div>
              {report.notes.notes && <p style={{ fontSize: ".88rem", color: "var(--text)", margin: 0 }}>{report.notes.notes}</p>}
            </div>
          )}
        </section>
      )}

      {/* 7. Optional Context (only if explicitly shared/present) */}
      {report.optionalContext && (report.optionalContext.bodyWeightKg != null || report.optionalContext.sleepMinutes != null) && (
        <section className="card" style={{ display: "grid", gap: ".5rem" }}>
          <span className="eyebrow">Optional Athlete Context</span>
          <div className="energy-strip" style={{ marginTop: 0 }}>
            {report.optionalContext.bodyWeightKg != null && (
              <div className="energy-cell">
                <span>Body Weight ({report.optionalContext.bodyWeightDay})</span>
                <strong className="num">{report.optionalContext.bodyWeightKg.toFixed(1)} kg</strong>
              </div>
            )}
            {report.optionalContext.sleepMinutes != null && (
              <div className="energy-cell">
                <span>Same-day Sleep</span>
                <strong className="num">
                  {Math.floor(report.optionalContext.sleepMinutes / 60)}h {report.optionalContext.sleepMinutes % 60}m
                </strong>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 8. Analyse with AI (Public Coaching & Self-Service Section) */}
      <section className="card no-print" style={{ display: "grid", gap: ".75rem" }}>
        <div className="split-row" style={{ flexWrap: "wrap", gap: ".4rem" }}>
          <span className="eyebrow" style={{ display: "inline-flex", alignItems: "center", gap: ".35rem", color: "var(--purple)" }}>
            <Sparkles size={14} /> Analyse with AI
          </span>
          <span style={{ fontSize: ".74rem", color: "var(--muted)" }}>Works in your own ChatGPT, Claude or Gemini account</span>
        </div>

        <div className="reminder-preset-row">
          {AI_ANALYSIS_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className={aiTemplate === tpl.id ? "btn-purple compact" : "reminder-preset-btn"}
              onClick={() => setAiTemplate(tpl.id)}
            >
              {tpl.label}
            </button>
          ))}
        </div>

        {aiTemplate === "custom" && (
          <input
            type="text"
            placeholder="Type your coaching question…"
            value={aiCustom}
            onChange={(e) => setAiCustom(e.target.value)}
          />
        )}

        <div className="button-row" style={{ marginTop: 0 }}>
          <button
            type="button"
            className="btn-indigo compact"
            onClick={async () => {
              await navigator.clipboard?.writeText(combinedAiText).catch(() => null);
              setAiMsg("Prompt & summary copied.");
            }}
          >
            <Copy size={13} /> Copy Summary + Prompt
          </button>
          <a
            href={buildAiLaunchUrl("chatgpt", combinedAiText)}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-teal compact download-link-btn"
            onClick={() => {
              void navigator.clipboard?.writeText(combinedAiText).catch(() => null);
              setAiMsg("Prompt copied — opening ChatGPT.");
            }}
          >
            ChatGPT <ExternalLink size={12} />
          </a>
          <a
            href={buildAiLaunchUrl("claude", combinedAiText)}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-amber compact download-link-btn"
            onClick={() => {
              void navigator.clipboard?.writeText(combinedAiText).catch(() => null);
              setAiMsg("Prompt copied — opening Claude.");
            }}
          >
            Claude <ExternalLink size={12} />
          </a>
          <a
            href={buildAiLaunchUrl("gemini", combinedAiText)}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-cyan compact download-link-btn"
            onClick={() => {
              void navigator.clipboard?.writeText(combinedAiText).catch(() => null);
              setAiMsg("Copied summary & prompt — paste into Gemini.");
            }}
          >
            Gemini <ExternalLink size={12} />
          </a>
        </div>

        <div className="button-row" style={{ marginTop: 0 }}>
          {publicToken ? (
            <>
              <a className="btn-cyan compact download-link-btn" href={`/api/workouts/shared/${publicToken}?format=csv`}>
                <Download size={13} /> Download CSV
              </a>
              <a className="btn-purple compact download-link-btn" href={`/api/workouts/shared/${publicToken}?format=json&mode=full`}>
                <Download size={13} /> AI JSON (Full)
              </a>
              <a className="secondary compact download-link-btn" href={`/api/workouts/shared/${publicToken}?format=json&mode=summary`}>
                <Download size={13} /> AI JSON (Summary)
              </a>
            </>
          ) : (
            <>
              <button type="button" className="btn-cyan compact" onClick={() => triggerDownload(`${filenameBase}.csv`, buildWorkoutCsv(report), "text/csv;charset=utf-8")}>
                <Download size={13} /> Download CSV
              </button>
              <button type="button" className="btn-purple compact" onClick={() => triggerDownload(`${filenameBase}-full.json`, JSON.stringify(buildAiJsonExport(report, "full"), null, 2), "application/json")}>
                <Download size={13} /> AI JSON (Full)
              </button>
            </>
          )}
          <button type="button" className="secondary compact" onClick={() => window.print()}>
            <Printer size={13} /> Print / PDF
          </button>
        </div>

        {aiMsg && (
          <div className="chart-takeaway is-good" role="status">
            <Check size={14} style={{ flexShrink: 0, marginTop: 2, color: "var(--teal)" }} />
            <span>{aiMsg}</span>
          </div>
        )}
      </section>

      {/* 9. Data Quality & Provenance */}
      <section className="card" style={{ display: "grid", gap: ".5rem" }}>
        <div className="split-row">
          <span className="eyebrow">Data Quality &amp; Provenance</span>
          <span className="pill">{report.metadata.sourceLabel}</span>
        </div>
        <div style={{ display: "grid", gap: ".35rem", fontSize: ".78rem", color: "var(--muted)" }}>
          {report.dataQuality.measuredFields.length > 0 && (
            <div><strong style={{ color: "var(--teal)" }}>Measured:</strong> {report.dataQuality.measuredFields.join(", ")}</div>
          )}
          {report.dataQuality.derivedFields.length > 0 && (
            <div><strong style={{ color: "var(--accent)" }}>FitnessTrackr-derived:</strong> {report.dataQuality.derivedFields.join(", ")}</div>
          )}
          {report.dataQuality.unavailableFields.length > 0 && (
            <div><strong style={{ color: "var(--muted)" }}>Unavailable:</strong> {report.dataQuality.unavailableFields.join(", ")}</div>
          )}
          {report.dataQuality.notes.map((n, i) => (
            <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: ".35rem" }}>
              <ShieldAlert size={13} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{n}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
