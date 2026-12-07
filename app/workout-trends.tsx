"use client";

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatWorkoutPace, summarizeWorkouts, workoutTrendBuckets, type WorkoutDay, type WorkoutFilter, type WorkoutSummary } from "../lib/workout-trends";

const dateLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
  timeZone: "UTC", day: "numeric", month: "short",
});

export function workoutDuration(seconds: number | null) {
  if (seconds == null || seconds <= 0) return "—";
  const rounded = Math.round(seconds);
  const h = Math.floor(rounded / 3600);
  const m = Math.floor(rounded % 3600 / 60);
  return h ? `${h}h ${m}m` : `${m}:${String(rounded % 60).padStart(2, "0")}`;
}

const metrics = [["count", "Workouts"], ["seconds", "Duration"], ["km", "Distance"], ["pace", "Pace"]] as const;
type Metric = typeof metrics[number][0];

function metricValue(metric: Metric, value: number | null) {
  if (value == null) return "—";
  if (metric === "seconds") return workoutDuration(value);
  if (metric === "km") return `${value.toFixed(2)} km`;
  if (metric === "pace") return formatWorkoutPace(value);
  return String(value);
}

export function WorkoutTrends({ days, from, to, daily, filter, workouts }: {
  days: WorkoutDay[]; from: string; to: string; daily: boolean; filter: WorkoutFilter; workouts: WorkoutSummary[];
}) {
  const [selectedMetric, setMetric] = useState<Metric>("count");
  const totals = summarizeWorkouts(workouts);
  const running = filter === "run" || filter === "outdoor-run" || filter === "treadmill";
  const available = metrics.filter(([key]) => key === "count" || (totals[key] != null && (key !== "pace" || running)));
  const metric = available.some(([key]) => key === selectedMetric) ? selectedMetric : "count";
  const label = available.find(([key]) => key === metric)?.[1] ?? "Workouts";
  const buckets = workoutTrendBuckets(days, from, to, filter, daily);
  const chartData = buckets.map((bucket) => ({ day: bucket.day < from ? from : bucket.day, value: bucket[metric] }));
  const record = filter !== "all" && filter !== "strength" ? totals.longest : null;

  return (
    <section className="card workout-trends" aria-label="Workout trends">
      <div className="workout-trend-metrics" role="group" aria-label="Trend metric">
        {available.map(([key, title]) => (
          <button type="button" key={key} aria-pressed={key === metric} onClick={() => setMetric(key)} className="secondary">
            <span>{title}</span><strong className="num">{metricValue(key, totals[key])}</strong>
          </button>
        ))}
      </div>
      <div className="workout-trend-chart" aria-label={`${label} by ${daily ? "day" : "week"}`}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={chartData} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="day" tickFormatter={dateLabel} minTickGap={22} tick={{ fontSize: 11, fill: "var(--muted)" }} />
            <YAxis width={52} allowDecimals={metric !== "count"} tickCount={4}
              tickFormatter={(value) => metric === "seconds" ? `${Math.round(value / 60)}m` : metric === "pace" ? formatWorkoutPace(value).split(" ")[0] : String(value)}
              tick={{ fontSize: 11, fill: "var(--muted)" }} />
            <Tooltip
              contentStyle={{ background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 12 }}
              itemStyle={{ color: "var(--text)" }}
              labelFormatter={(value) => `${daily ? "" : "From "}${dateLabel(String(value))}`}
              formatter={(value) => [metricValue(metric, Number(value)), label]} />
            <Bar dataKey="value" fill="var(--accent)" radius={[5, 5, 0, 0]} maxBarSize={42} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="metric-provenance">{daily ? "Daily" : "Weekly"} {metric === "pace" ? "distance-weighted pace" : "totals"} · {dateLabel(from)} to {dateLabel(to)}</p>
      {record?.distanceMeters != null && (
        <div className="split-row workout-record">
          <span>Longest in this range</span>
          <strong className="num">{metricValue("km", record.distanceMeters / 1000)}</strong>
        </div>
      )}
    </section>
  );
}
