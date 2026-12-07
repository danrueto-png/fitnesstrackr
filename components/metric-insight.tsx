"use client";

import { ChevronRight, X } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import type { InsightLabel } from "../lib/metric-insights";
import type { InsightTopic, MetricInsight } from "../lib/insight-model";
import type { PracticalInsight } from "../lib/practical-insights";
import type { RecoveryBand } from "../lib/recovery-insights";

export function InsightBadge({ label, tone }: InsightLabel) {
  return <span className={`metric-insight-badge is-${tone}`}>{label}</span>;
}

export function InsightDot({ className = "" }: { className?: string }) {
  return <span className={`metric-insight-dot ${className}`} aria-hidden="true" />;
}

export const InsightDismissContext = createContext<((insight: MetricInsight) => Promise<void>) | null>(null);

const insightLabels: Record<InsightTopic, string> = {
  sleep: "Sleep", recovery: "Recovery", strain: "Strain", workouts: "Workouts", steps: "Steps", cardio: "Cardio load",
  muscular: "Muscular load", energy: "Energy balance", protein: "Protein", fibre: "Fibre", carbs: "Carbs", fat: "Fat",
  weight: "Weight", waist: "Waist", bodyfat: "Body fat", vo2: "VO₂ max", "resting-hr": "Resting heart rate", hrv: "HRV",
};

export function AiInsightNote({ insight, onOpen, children, dismissible = true }: { insight?: MetricInsight; onOpen?: () => void; children?: ReactNode; dismissible?: boolean }) {
  const onDismiss = useContext(InsightDismissContext);
  const [pending, setPending] = useState<string>();
  const [failed, setFailed] = useState<string>();
  if (!insight) return null;
  const label = insightLabels[insight.topic];

  async function dismiss(item: MetricInsight) {
    if (!onDismiss) return;
    setPending(item.id);
    setFailed(undefined);
    try { await onDismiss(item); }
    catch { setFailed(item.id); }
    finally { setPending(undefined); }
  }

  const content = <span className="chatgpt-insight-copy">
    <span className={`chatgpt-insight-heading${dismissible && onDismiss ? " has-dismiss" : ""}`}>
      {/* Official OpenAI Blossom from the OpenAI brand kit. */}
      <img className="chatgpt-insight-mark" src="/openai-blossom.svg" width={44} height={44} alt="" />
      <span className="chatgpt-insight-heading-text">
        <strong>{insight.title ?? `${label} insight`}</strong>
        <span className="chatgpt-insight-byline">ChatGPT insight</span>
      </span>
    </span>
    <span className="chatgpt-insight-message">
      <span className="chatgpt-insight-detail">{insight.detail}</span>
      {onOpen && <ChevronRight size={16} aria-hidden="true" />}
    </span>
  </span>;
  return <aside className={`chatgpt-insight${onOpen ? " is-preview" : ""}`} aria-label={`${label} insight from ChatGPT`}>
    {onOpen ? <button type="button" className="chatgpt-insight-open" aria-label={`Open ${label} insight`} onClick={onOpen}>{content}</button> : content}
    {dismissible && onDismiss && <button type="button" className="chatgpt-insight-dismiss" aria-label={`Dismiss ${label} insight`}
      onClick={() => void dismiss(insight)} disabled={pending === insight.id}><X size={15} aria-hidden="true" /></button>}
    {children}
    {failed === insight.id && <p className="metric-provenance" role="alert">Couldn’t dismiss this insight. Try again.</p>}
  </aside>;
}

export const recoveryIndicatorColor: Record<RecoveryBand, string> = {
  optimal: "var(--recovery-color)", moderate: "var(--amber)", strained: "var(--status-bad)", unavailable: "var(--muted-2)",
};

export function InsightNote({ insight }: { insight: PracticalInsight }) {
  return <aside className={`metric-insight-note is-${insight.tone}`}>
    <span><strong>{insight.title}</strong><small>{insight.detail}</small></span>
  </aside>;
}
