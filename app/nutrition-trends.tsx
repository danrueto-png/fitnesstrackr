"use client";

import type { CalorieGoalMode } from "../lib/calorie-goal";
import { weightReadingsThrough } from "../lib/metrics";
import { formatMetricChange } from "../lib/metric-insights";
import { macroComparison } from "../lib/practical-insights";

import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { NutritionHistory, TrackingMode, TrackerSnapshot } from "./types";

interface NutritionTrendsProps {
  history: NutritionHistory;
  tracker: TrackerSnapshot;
  trackingMode?: TrackingMode;
  weightPreference?: import("../lib/data-source-settings").SourceRule;
  goalMode: CalorieGoalMode;
  span?: 7 | 30;
  onSpanChange?: (span: 7 | 30) => void;
  focus?: "protein" | "fibre" | "carbs" | "fat";
}

type TrendView = "energy" | "protein" | "quality" | "body" | "recovery" | "activity";

const tooltipStyle = {
  background: "var(--surface)",
  border: "1px solid var(--border-strong)",
  borderRadius: 12,
  color: "var(--text)",
};

const balanceColor = (deficit: number | null) => (deficit == null ? "var(--muted-2)" : deficit > 50 ? "#ef4444" : deficit < -50 ? "#3b82f6" : "#10b981");
const mean = (values: (number | null)[]) => {
  const known = values.filter((v): v is number => v != null);
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
};
const round0 = (v: number | null) => (v == null ? "—" : Math.round(v).toLocaleString("en-GB"));

export function NutritionTrends({ history, tracker, trackingMode, weightPreference, goalMode, span: controlledSpan, onSpanChange, focus }: NutritionTrendsProps) {
  const [localSpan, setLocalSpan] = useState<7 | 30>(30);
  const span = controlledSpan ?? localSpan;
  const setSpan = (next: 7 | 30) => (onSpanChange ? onSpanChange(next) : setLocalSpan(next));
  const [view, setView] = useState<TrendView>("energy");
  const [energyMode, setEnergyMode] = useState<"net" | "intake">("net");

  const isFitbitMode = (trackingMode ?? history.trackingMode) === "fitbit";
  const activeView: TrendView =
    !isFitbitMode && (view === "recovery" || view === "activity") ? "energy" : view;

  const metricTabs = useMemo(() => {
    const base: [TrendView, string][] = [
      ["energy", "Intake vs Burn"],
      ["protein", "Protein & Fibre"],
      ["quality", "Food estimates & Fibre"],
      ["body", "Weight & Waist"],
    ];
    if (isFitbitMode) {
      base.push(["recovery", "Recovery & Sleep"], ["activity", "Activity & Burn"]);
    }
    return base;
  }, [isFitbitMode]);

  const data = useMemo(() => {
    const days = span === 7 ? history.days.slice(-7) : history.days;
    const rollByDay = new Map(history.rolling.map((r) => [r.day, r]));
    const weightMap = new Map(weightReadingsThrough(tracker.readings, days, days.at(-1)?.day ?? "", weightPreference).map((r) => [r.date, r.value]));
    const waistMap = new Map<string, number>();
    for (const r of tracker.readings) {
      if (r.metric === "waist" && r.side === "none") waistMap.set(r.date, r.value);
    }

    return days.map((d) => {
      const roll = rollByDay.get(d.day);
      return {
        day: d.day.slice(5),
        intake: d.totals.calories,
        burn: d.energy?.totalKcal ?? null,
        deficit: d.diaryComplete && !d.provisional ? d.deficit : null,
        rollingDeficit: roll?.rollingDeficit7d ?? null,
        protein: d.totals.proteinG,
        fibre: d.totals.fibreG,
        carbs: d.totals.carbsG,
        fat: d.totals.fatG,
        macroGoal: focus ? d.macroTargets[`${focus}G`] : d.macroTargets.proteinG,
        rollingProtein: roll?.rollingProtein7d ?? null,
        score: d.nutritionScore?.score ?? null,
        wholeFoodPct: d.nutritionScore?.wholeFoodPct ?? null,
        weight: weightMap.get(d.day) ?? null,
        waist: waistMap.get(d.day) ?? null,
        rhr: d.recovery?.restingHrBpm ?? null,
        hrv: d.recovery?.hrvRmssdMs ?? null,
        sleepHours: d.sleep ? Number((d.sleep.minutesAsleep / 60).toFixed(1)) : null,
        steps: d.energy?.steps ?? null,
        azm: d.energy?.activeZoneMinutes ?? null,
      };
    });
  }, [history, span, tracker.readings, weightPreference, focus]);

  const insight = useMemo(() => {
    if (focus) {
      const through = history.days.at(-1)?.day;
      const stats = through ? macroComparison(history.days, through, `${focus}G`, span) : null;
      return { text: stats ? `${stats.hit} of ${stats.count} logged days met your goal.` : "Log at least three complete days to compare with your goals.",
        tone: "is-info", kpis: [["Daily average", stats ? `${round0(stats.average)} g` : "—"], ["Average goal", stats ? `${round0(stats.goal)} g` : "—"]] as [string, string][] };
    }
    const first = <K extends keyof (typeof data)[number]>(key: K) => data.find((d) => d[key] != null)?.[key] as number | undefined;
    const last = <K extends keyof (typeof data)[number]>(key: K) => [...data].reverse().find((d) => d[key] != null)?.[key] as number | undefined;
    if (activeView === "energy") {
      const avgDeficit = mean(data.map((d) => d.deficit));
      const paired = data.filter((d) => d.deficit != null);
      const text = avgDeficit == null ? "Not enough comparable days yet. This uses days with food and burn recorded."
        : avgDeficit > 50 ? `Estimated average deficit of ${Math.round(avgDeficit)} kcal/day.${goalMode === "bulk" ? " Review your logged intake against your bulk target." : " Compare it with your longer weight trend."}`
          : avgDeficit < -50 ? `Estimated average surplus of ${Math.round(Math.abs(avgDeficit))} kcal/day.${goalMode === "cut" ? " Review your logged intake against your cut target." : " Compare it with your longer weight trend."}`
            : "Near maintenance on average.";
      return { text, tone: avgDeficit == null ? "is-info" : Math.abs(avgDeficit) <= 50 ? "is-good" : goalMode !== "maintain" && (avgDeficit > 0) === (goalMode === "cut") ? "is-good" : "is-warn", kpis: [["Avg intake", `${round0(mean(paired.map((d) => d.intake)))} kcal`], ["Avg burn", `${round0(mean(paired.map((d) => d.burn)))} kcal`], ["Avg balance", avgDeficit == null ? "—" : `${avgDeficit > 0 ? "−" : "+"}${Math.abs(Math.round(avgDeficit))}`]] as [string, string][] };
    }
    if (activeView === "protein") {
      const through = history.days.at(-1)?.day;
      const protein = through ? macroComparison(history.days, through, "proteinG", span) : null;
      const fibre = through ? macroComparison(history.days, through, "fibreG", span) : null;
      const comparison = protein?.previous == null ? "" : ` ${formatMetricChange(protein.average - protein.previous, "g/day", 0)} vs the previous ${span} days.`;
      return { text: protein ? `Protein goal met on ${protein.hit} of ${protein.count} logged days, using the target set for each date.${comparison}` : "Log at least three days with protein to compare against your targets.", tone: protein && protein.hit / protein.count >= .6 ? "is-good" : "is-info", kpis: [["Avg protein", protein ? `${round0(protein.average)} g` : "—"], ["Avg fibre", fibre ? `${round0(fibre.average)} g` : "—"], ["Avg protein goal", protein ? `${round0(protein.goal)} g` : "—"]] as [string, string][] };
    }
    if (activeView === "quality") {
      const s = mean(data.map((d) => d.score));
      return { text: s == null ? "No food scores in this range." : `Avg food heuristic ${Math.round(s)}/100 — a rough guide, not a medical rating.`, tone: "is-info", kpis: [["Avg score", s == null ? "—" : `${Math.round(s)}/100`], ["Whole-food", `${round0(mean(data.map((d) => d.wholeFoodPct)))}%`], ["Avg fibre", `${round0(mean(data.map((d) => d.fibre)))} g`]] as [string, string][] };
    }
    if (activeView === "body") {
      const w0 = first("weight"), w1 = last("weight");
      const dw = w0 != null && w1 != null ? w1 - w0 : null;
      const c0 = first("waist"), c1 = last("waist");
      const dc = c0 != null && c1 != null ? c1 - c0 : null;
      return { text: dw == null ? "Log at least two weigh-ins to see a trend." : `Weight ${Math.abs(dw) < 0.1 ? "steady" : dw < 0 ? `down ${Math.abs(dw).toFixed(1)} kg` : `up ${dw.toFixed(1)} kg`} over ${span} days`, tone: "is-info", kpis: [["Latest weight", w1 == null ? "—" : `${w1.toFixed(1)} kg`], ["Change", dw == null ? "—" : `${dw > 0 ? "+" : ""}${dw.toFixed(1)} kg`], ["Waist change", dc == null ? "—" : `${dc > 0 ? "+" : ""}${dc.toFixed(1)} cm`]] as [string, string][] };
    }
    if (activeView === "recovery") {
      const sl = mean(data.map((d) => d.sleepHours));
      return { text: sl == null ? "No sleep logged in this range." : `Avg sleep ${sl.toFixed(1)}h · resting HR ${round0(mean(data.map((d) => d.rhr)))} bpm`, tone: "is-info", kpis: [["Avg sleep", sl == null ? "—" : `${sl.toFixed(1)}h`], ["Resting HR", `${round0(mean(data.map((d) => d.rhr)))} bpm`], ["HRV", `${round0(mean(data.map((d) => d.hrv)))} ms`]] as [string, string][] };
    }
    const st = mean(data.map((d) => d.steps));
    return { text: st == null ? "No steps in this range." : `Avg ${Math.round(st).toLocaleString("en-GB")} steps/day · ${round0(mean(data.map((d) => d.azm)))} active zone min`, tone: "is-info", kpis: [["Avg steps", round0(st)], ["Active zone min", round0(mean(data.map((d) => d.azm)))], ["Best day", round0(data.reduce<number | null>((m, d) => (d.steps != null && (m == null || d.steps > m) ? d.steps : m), null))]] as [string, string][] };
  }, [data, activeView, goalMode, history.days, span, focus]);

  const focusLabel = focus ? focus[0].toUpperCase() + focus.slice(1) : "";
  if (focus) return <section className="card chart-card" aria-label={`${focusLabel} trends`}>
    <div className="segments" aria-label="Trend range">
      {([7, 30] as const).map((days) => <button key={days} type="button" aria-pressed={span === days} onClick={() => setSpan(days)}>{days} days</button>)}
    </div>
    <div className="energy-strip" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
      {insight.kpis.map(([label, value]) => <div className="energy-cell" key={label}><span>{label}</span><strong className="num">{value}</strong></div>)}
    </div>
    <p className="metric-provenance">{insight.text}</p>
    <ResponsiveContainer width="100%" height={220}>
      <ComposedChart data={data} margin={{ left: -12, right: 10, top: 10 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="day" stroke="var(--muted)" tick={{ fontSize: 11 }} />
        <YAxis width={46} stroke="var(--muted)" tick={{ fontSize: 11 }} />
        <Tooltip contentStyle={tooltipStyle} />
        <Bar dataKey={focus} name={`${focusLabel} (g)`} fill={`var(--macro-${focus})`} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        <Line dataKey="macroGoal" name="Goal (g)" stroke="var(--muted)" strokeDasharray="4 4" dot={false} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  </section>;

  return (
    <section className="card chart-card">
      <div className="chart-controls">
        <div className="pill-tabs" role="tablist" aria-label="Trend metric">
          {metricTabs.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={activeView === k} onClick={() => setView(k)}>
              {label}
            </button>
          ))}
        </div>
        {!onSpanChange && <div className="segments" aria-label="Trend range">
          {([7, 30] as const).map((days) => (
            <button key={days} type="button" aria-pressed={span === days} onClick={() => setSpan(days)}>
              {days}d
            </button>
          ))}
        </div>}
      </div>

      <div className={`chart-takeaway ${insight.tone}`}>{insight.text}</div>
      <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: ".5rem" }}>
        {insight.kpis.map(([label, value]) => (
          <div className="energy-cell" key={label}><span>{label}</span><strong className="num">{value}</strong></div>
        ))}
      </div>

      <p className="metric-provenance">Missing days stay blank · food scores are rough heuristics, not medical ratings.</p>
      <div className="chart" style={{ marginTop: ".75rem" }}>
        {activeView === "energy" && (
          <>
            <div className="segments" aria-label="Energy chart type" style={{ marginBottom: ".5rem" }}>
              <button type="button" aria-pressed={energyMode === "net"} onClick={() => setEnergyMode("net")}>Net balance</button>
              <button type="button" aria-pressed={energyMode === "intake"} onClick={() => setEnergyMode("intake")}>Intake vs burn</button>
            </div>
            {energyMode === "net" ? (
              <>
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={data} margin={{ left: -12, right: 10, top: 10 }}>
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="day" stroke="var(--muted)" tick={{ fontSize: 11 }} />
                    <YAxis width={50} stroke="var(--muted)" tick={{ fontSize: 11 }} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v) => (v == null ? "" : `${Number(v) > 0 ? "Deficit" : "Surplus"} ${Math.abs(Math.round(Number(v)))} kcal`)} />
                    <ReferenceLine y={0} stroke="var(--muted)" />
                    <Bar name="Balance" dataKey="deficit" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                      {data.map((d) => <Cell key={d.day} fill={balanceColor(d.deficit)} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
                <div className="chart-legend">
                  <span style={{ color: "#ef4444" }}>Above 0 = deficit</span>
                  <span style={{ color: "#10b981" }}>±50 balanced</span>
                  <span style={{ color: "#3b82f6" }}>Below 0 = surplus</span>
                </div>
              </>
            ) : (
              <>
            <ResponsiveContainer width="100%" height={240}>
              <ComposedChart data={data} margin={{ left: -12, right: 10, top: 10 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis xAxisId="back" dataKey="day" stroke="var(--muted)" tick={{ fontSize: 11 }} />
                <XAxis xAxisId="front" dataKey="day" hide />
                <YAxis width={50} stroke="var(--muted)" tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar
                  xAxisId="back"
                  name="Total Burn / TDEE (kcal)"
                  dataKey="burn"
                  fill="#f97316"
                  fillOpacity={0.28}
                  stroke="#f97316"
                  strokeWidth={1.2}
                  barSize={span === 7 ? 28 : 15}
                  radius={[5, 5, 0, 0]}
                  isAnimationActive={false}
                />
                <Bar
                  xAxisId="front"
                  name="Intake (kcal)"
                  dataKey="intake"
                  fill="#6366f1"
                  barSize={span === 7 ? 16 : 9}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
            <div className="chart-legend">
              <span style={{ color: "#f97316" }}>Burn / TDEE (back bar)</span>
              <span style={{ color: "#6366f1" }}>Intake (front bar)</span>
            </div>
              </>
            )}
          </>
        )}

        {activeView === "protein" && (
          <>
            <ResponsiveContainer width="100%" height={240}>
              <ComposedChart data={data} margin={{ left: -12, right: 10, top: 10 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis xAxisId="back" dataKey="day" stroke="var(--muted)" tick={{ fontSize: 11 }} />
                <XAxis xAxisId="front" dataKey="day" hide />
                <YAxis width={46} stroke="var(--muted)" tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar
                  xAxisId="back"
                  name="Protein (g)"
                  dataKey="protein"
                  fill="var(--macro-protein)"
                  fillOpacity={0.3}
                  stroke="var(--macro-protein)"
                  strokeWidth={1.2}
                  barSize={span === 7 ? 28 : 15}
                  radius={[5, 5, 0, 0]}
                  isAnimationActive={false}
                />
                <Bar
                  xAxisId="front"
                  name="Fibre (g)"
                  dataKey="fibre"
                  fill="var(--macro-fibre)"
                  barSize={span === 7 ? 16 : 9}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
                <Line xAxisId="back" name="7d avg protein (g)" type="monotone" dataKey="rollingProtein" stroke="var(--accent)" strokeWidth={2} strokeDasharray="4 4" dot={false} connectNulls={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
            <div className="chart-legend">
              <span style={{ color: "var(--macro-protein)" }}>Protein (back bar)</span>
              <span style={{ color: "var(--macro-fibre)" }}>Fibre (front bar)</span>
              <span style={{ color: "var(--accent)" }}>7d avg protein</span>
            </div>
          </>
        )}

        {activeView === "quality" && (
          <>
            <ResponsiveContainer width="100%" height={240}>
              <ComposedChart data={data} margin={{ left: -12, right: 10, top: 10 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="day" stroke="var(--muted)" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="score" width={46} domain={[0, 100]} stroke="var(--muted)" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="fibre" orientation="right" width={36} stroke="var(--macro-fibre)" tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar yAxisId="score" name="Food heuristic (/100)" dataKey="score" fill="var(--teal)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Line yAxisId="score" name="Estimated whole-food share (%)" type="monotone" dataKey="wholeFoodPct" stroke="var(--accent)" strokeWidth={2} dot={{ r: 2.5 }} connectNulls={false} isAnimationActive={false} />
                <Line yAxisId="fibre" name="Fibre (g)" type="monotone" dataKey="fibre" stroke="var(--macro-fibre)" strokeWidth={2.2} dot={{ r: 2.5 }} connectNulls={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
            <div className="chart-legend">
              <span style={{ color: "var(--teal)" }}>Food heuristic (/100)</span>
              <span style={{ color: "var(--accent)" }}>Estimated whole-food share (%)</span>
              <span style={{ color: "var(--macro-fibre)" }}>Fibre (g)</span>
            </div>
          </>
        )}

        {activeView === "body" && (
          <>
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={data} margin={{ left: -12, right: 10, top: 10 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="day" stroke="var(--muted)" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="weight" width={48} domain={["auto", "auto"]} stroke="var(--muted)" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="waist" orientation="right" width={40} domain={["auto", "auto"]} stroke="var(--amber)" tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={tooltipStyle} />
                <Line yAxisId="weight" name="Weight (kg)" type="monotone" dataKey="weight" stroke="var(--teal)" strokeWidth={2.3} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
                <Line yAxisId="waist" name="Waist (cm)" type="monotone" dataKey="waist" stroke="var(--amber)" strokeWidth={2.3} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
            <div className="chart-legend">
              <span style={{ color: "var(--teal)" }}>Weight (kg)</span>
              <span style={{ color: "var(--amber)" }}>Waist (cm)</span>
            </div>
          </>
        )}

        {activeView === "recovery" && (
          <>
            <ResponsiveContainer width="100%" height={240}>
              <ComposedChart data={data} margin={{ left: -12, right: 10, top: 10 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="day" stroke="var(--muted)" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="left" width={46} stroke="var(--muted)" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="right" orientation="right" width={36} domain={[0, 14]} stroke="var(--muted)" tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar yAxisId="right" name="Sleep (hrs)" dataKey="sleepHours" fill="var(--teal)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Line yAxisId="left" name="Resting HR (bpm)" type="monotone" dataKey="rhr" stroke="var(--amber)" strokeWidth={2.2} dot={{ r: 2.5 }} connectNulls={false} isAnimationActive={false} />
                <Line yAxisId="left" name="HRV RMSSD (ms)" type="monotone" dataKey="hrv" stroke="var(--accent)" strokeWidth={2.2} dot={{ r: 2.5 }} connectNulls={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
            <div className="chart-legend">
              <span style={{ color: "var(--teal)" }}>Sleep (hrs)</span>
              <span style={{ color: "var(--amber)" }}>Resting HR (bpm)</span>
              <span style={{ color: "var(--accent)" }}>HRV (ms)</span>
            </div>
          </>
        )}

        {activeView === "activity" && (
          <>
            <ResponsiveContainer width="100%" height={240}>
              <ComposedChart data={data} margin={{ left: -12, right: 10, top: 10 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="day" stroke="var(--muted)" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="steps" width={52} stroke="var(--muted)" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="azm" orientation="right" width={40} stroke="var(--muted)" tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar yAxisId="steps" name="Steps" dataKey="steps" fill="var(--accent)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Line yAxisId="azm" name="Active Zone Minutes" type="monotone" dataKey="azm" stroke="var(--amber)" strokeWidth={2.3} dot={{ r: 2.5 }} connectNulls={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
            <div className="chart-legend">
              <span style={{ color: "var(--accent)" }}>Steps</span>
              <span style={{ color: "var(--amber)" }}>Active Zone Minutes (AZM)</span>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
