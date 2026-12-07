"use client";

import { ArrowLeft } from "lucide-react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AiInsightNote, InsightBadge } from "../components/metric-insight";
import type { MetricInsight } from "../lib/insight-model";
import { formatMetricChange, metricHistory, metricReferences, wearableMetricInsight } from "../lib/metric-insights";
import { formatSourceLabel } from "../lib/source-priority";

export const bodyMetricDetails = {
  vo2: { label: "VO₂ Max", short: "VO₂ Max", unit: "mL/kg/min", changeUnit: "mL/kg/min", precision: 1,
    meaning: "VO₂ max estimates how much oxygen you can use during hard exercise, relative to your body weight.",
    next: "Compare a few readings from similar sessions on the same device. A trend over several weeks tells you more than one estimate.",
    source: metricReferences.fitness, sourceLabel: "FRIEND treadmill reference" },
  bodyfat: { label: "Body Fat", short: "Body Fat", unit: "%", changeUnit: "pp", precision: 1,
    meaning: "Body fat percentage estimates how much of your weight is fat. Even small changes in measurement conditions can move the number.",
    next: "Measure under similar conditions on the same device. Look at the trend alongside your waist measurements.",
    source: metricReferences.bodyFat, sourceLabel: "Gallagher body fat reference" },
  "resting-hr": { label: "Resting Heart Rate", short: "RHR", unit: "bpm", changeUnit: "bpm", precision: 0,
    meaning: "RHR is how many times your heart beats per minute while you’re at rest.",
    next: "If it shifts for a few days, check whether sleep, training or your usual routine changed around the same time.",
    source: metricReferences.restingHr, sourceLabel: "American Heart Association" },
  hrv: { label: "Heart Rate Variability", short: "HRV", unit: "ms", changeUnit: "ms", precision: 0,
    meaning: "HRV measures how much the time between heartbeats varies. Your own overnight pattern is the most useful comparison.",
    next: "Compare overnight readings from the same device and look for a shift across several nights.",
    source: metricReferences.hrv, sourceLabel: "Cleveland Clinic" },
} as const;

export type BodyWearableMetric = keyof typeof bodyMetricDetails;

export function BodyMetricReport({ metric, history, insight, aiInsight, onBack }: {
  metric: BodyWearableMetric;
  history: ReturnType<typeof metricHistory>;
  insight: ReturnType<typeof wearableMetricInsight>;
  aiInsight?: MetricInsight;
  onBack: () => void;
}) {
  const definition = bodyMetricDetails[metric];
  const { latest, previous, baseline, sampleCount, comparable } = history;
  const valueText = (value: number) => `${value.toFixed(definition.precision)}${definition.unit === "%" ? "" : " "}${definition.unit}`;
  const dateText = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { month: "short", day: "numeric", timeZone: "UTC" });
  return <>
    <div className="page-header sticky-subpage-header metric-report-header">
      <button type="button" className="secondary compact" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" /> Back</button>
      <h1>{definition.label}</h1>
    </div>
    <section className="card metric-detail" data-metric={metric} aria-label={`${definition.short} reading and comparison`}>
      {latest ? <>
        <div className="metric-detail-heading">
          <strong className="num">{valueText(latest.value)}</strong>
          <InsightBadge {...insight.status} />
        </div>
        <p className="metric-provenance">{dateText(latest.day)}{latest.source ? ` · ${formatSourceLabel(latest.source)}` : ""}</p>
        {insight.reference && <p className="metric-reference-copy">{insight.reference}</p>}
        <div className="metric-detail-comparisons">
          {previous && <div><span>Vs {dateText(previous.day)}</span><strong className="num">{formatMetricChange(latest.value - previous.value, definition.changeUnit, definition.precision)}</strong></div>}
          {baseline != null && <div><span>Typical · prior 30 days</span><strong className="num">{valueText(baseline)}</strong></div>}
        </div>
        {baseline != null && <p className="metric-provenance">Median of {sampleCount} earlier same-source readings.</p>}
        {comparable.length > 1 ? <div className="chart" style={{ height: 180 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={comparable} margin={{ left: -8, right: 10, top: 10 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="day" tick={{ fontSize: 10 }} tickFormatter={dateText} minTickGap={22} />
              <YAxis domain={["auto", "auto"]} tick={{ fontSize: 10 }} width={42} />
              <Tooltip labelFormatter={(day) => dateText(String(day))} formatter={(value) => valueText(Number(value))} />
              {baseline != null && <ReferenceLine y={baseline} stroke="var(--muted)" strokeDasharray="4 5" />}
              <Line dataKey="value" name={definition.short} stroke="var(--metric-accent)" strokeWidth={2.4} dot={{ r: 2.5 }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div> : <p className="metric-provenance">A second reading from the same source will show your first comparison.</p>}
      </> : <p className="empty">No synced {definition.short} readings yet.</p>}
    </section>
    <AiInsightNote insight={aiInsight} />
    <section className="card metric-detail-explanation" aria-label="What this means">
      <h2>What this means</h2>
      <p>{definition.meaning}</p>
      {!insight.reference && (metric === "vo2" || metric === "bodyfat") && <p className="metric-provenance">The published comparison needs a supported adult age and a matching profile in Settings.</p>}
      {metric === "vo2" && <p className="metric-provenance">Wearable estimates and treadmill lab tests can give different results.</p>}
      {metric === "bodyfat" && <p className="metric-provenance">Changes are shown in percentage points (pp).</p>}
      <p className="metric-detail-next"><strong>What to watch</strong> {definition.next}</p>
      <a href={definition.source} target="_blank" rel="noreferrer">{definition.sourceLabel}</a>
    </section>
  </>;
}
