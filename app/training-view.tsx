"use client";

import { canStartGoogleLink } from "./google-access-panel";
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { ArrowLeft, ChartNoAxesColumnIncreasing, ChevronLeft, ChevronRight, Pencil, RefreshCw, Share2, SlidersHorizontal, Upload } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useSubpageNavigation } from "../components/dashboard-navigation";
import { EditWidgetsButton, WidgetEditor } from "../components/widget-controls";
import { resolveWidgetLayout, trainingWidgets, type WidgetItem } from "../lib/widget-layout";
import { BevelScoreRing } from "../components/bevel-widgets";
import { AiInsightNote, InsightBadge, InsightDot, InsightNote, recoveryIndicatorColor } from "../components/metric-insight";
import { recoveryFocus, strainFocus } from "../lib/practical-insights";
import { insightForDay, latestInsightForDay, type AiInsights } from "../lib/insight-model";
import { DaySwipeContainer } from "../components/day-swipe-container";
import { GoogleConnectLink } from "../components/google-connect-link";
import { FitbitPulseIcon, FlameBurnIcon, FootstepsIcon } from "../components/icons";
import { MuscleFreshnessMap, muscleState } from "../components/muscle-map-svg";
import { WorkoutSourceBadge } from "../components/workout-source-badge";
import { WorkoutReportView } from "../components/workout-report-view";
import { WorkoutShareSheet } from "../components/workout-share-sheet";
import type { WorkoutReportPayload } from "../lib/workout-export";
import type { WorkoutShareSummary } from "../lib/workout-sharing";
import { formatWorkoutTitle } from "../lib/workout-display";
import type { StrainActivityBreakdown } from "../lib/strain-data";
import { computeCompositeStrain, computeTargetStrain, computeWalkingContribution, DEFAULT_DAILY_STEP_GOAL } from "../lib/strain-engine";
import type { LoadStatusAssessment, TrainingLoadSummary } from "../lib/training-load";
import { addDays } from "../lib/nutrition-model";
import { classifyWorkout, formatWorkoutPace, matchesWorkoutFilter, workoutFilters, workoutPace, type WorkoutDay, type WorkoutFilter, type WorkoutSummary } from "../lib/workout-trends";
import { WorkoutTrends, workoutDuration } from "./workout-trends";
import {
  fmtRelativeSync,
  recoveryAvailabilityLabel,
  type AppTab,
  type DailyStrainView,
  type GoogleIntegrationStatus,
  type HevyIntegrationStatus,
  type NutritionHistory,
  type OpenWearablesIntegrationStatus,
  type PulseInsightsView,
  type RecoveryInsightView,
  type StrainSettings,
  type ThemeMode,
  type WearableProfile,
} from "./types";

export type TrainingOriginReturn = {
  tab: AppTab;
  scrollY: number;
  day: string;
};

export type TrainingLaunchTarget =
  | { kind: "strain"; day: string; returnTo?: TrainingOriginReturn }
  | { kind: "recovery"; day: string; returnTo?: TrainingOriginReturn }
  | { kind: "walking-7d"; day: string; returnTo?: TrainingOriginReturn }
  | { kind: "activity"; day: string; activityId: string; returnTo?: TrainingOriginReturn };

interface TrainingViewProps {
  today: string;
  timezone?: string;
  selectedDay: string;
  strain: DailyStrainView;
  history30?: NutritionHistory;
  recoveryInsights?: RecoveryInsightView;
  pulseInsights?: PulseInsightsView | null;
  aiInsights?: AiInsights;
  strainSettings: StrainSettings;
  hevy: HevyIntegrationStatus;
  google?: GoogleIntegrationStatus;
  openWearables?: OpenWearablesIntegrationStatus;
  wearableProfile?: WearableProfile;
  phoneStepsEnabled?: boolean;
  activityRevision: string;
  widgetLayout?: WidgetItem[];
  onSaveWidgets: (items: WidgetItem[] | null) => Promise<void>;
  launchTarget?: TrainingLaunchTarget | null;
  onConsumeLaunchTarget?: () => void;
  onReturnToOrigin?: (origin: TrainingOriginReturn) => void;
  theme: ThemeMode;
  busy: boolean;
  loading: boolean;
  onSelectDay: (day: string) => void;
  onRecomputeDay: (day: string) => void;
  onImportHevy: (rawText: string) => Promise<boolean>;
  onSyncHevy: () => Promise<void>;
  onOpenSettings: () => void;
  onOpenPhoneSteps: () => void;
}

type DrilldownPage =
  | null
  | { kind: "widgets" | "walking"; returnTo?: TrainingOriginReturn }
  | { kind: "strain"; returnTo?: TrainingOriginReturn }
  | { kind: "muscular"; returnTo?: TrainingOriginReturn }
  | { kind: "cardio"; returnTo?: TrainingOriginReturn }
  | { kind: "muscles"; returnTo?: TrainingOriginReturn }
  | { kind: "recovery"; returnTo?: TrainingOriginReturn }
  | { kind: "activities"; returnTo?: TrainingOriginReturn }
  | { kind: "activity"; id: string; workout?: WorkoutSummary; day?: string; fromHistory?: boolean; returnTo?: TrainingOriginReturn };

function workoutDayLabel(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
    timeZone: "UTC", weekday: "short", day: "numeric", month: "short",
  });
}

function workoutStats(workout: WorkoutSummary, dateLabel: string) {
  const type = classifyWorkout(workout);
  const label = workoutFilters.find(([key]) => key === type)?.[1];
  const displayTitle = formatWorkoutTitle(workout.title, workout.exerciseType, workout.displayTitle);
  const headerLabel = displayTitle || (label === "Other workouts" ? "Workout" : label) || "Workout";
  const pace = type === "run" || type === "outdoor-run" || type === "treadmill" || type === "walk" ? workoutPace(workout) : null;
  const stats = [
    ["Duration", workout.durationSeconds == null ? null : workoutDuration(workout.durationSeconds)],
    ["Distance", workout.distanceMeters != null && workout.distanceMeters > 0 ? `${(workout.distanceMeters / 1000).toFixed(2)} km` : null],
    ["Avg pace", pace == null ? null : formatWorkoutPace(pace)],
    ["Avg heart rate", workout.avgHrBpm == null ? null : `${Math.round(workout.avgHrBpm)} bpm`],
    ["Calories", workout.caloriesKcal == null ? null : `${Math.round(workout.caloriesKcal)} kcal`],
  ] as const;
  return (
    <section className="card workout-trends" aria-label="Workout summary">
      <div className="split-row">
        <strong>{headerLabel}</strong>
        <span>{dateLabel}</span>
      </div>
      <div>
        <WorkoutSourceBadge source={workout.source} id={workout.id} size={14} />
      </div>
      <div className="workout-trend-metrics">
        {stats.filter(([, value]) => value != null).map(([name, value]) => (
          <div key={name} className="energy-cell"><span>{name}</span><strong className="num">{value}</strong></div>
        ))}
      </div>
    </section>
  );
}

function fmtSleep(minutes: number | null): string {
  if (minutes == null) return "—";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function statusPillClass(tone: LoadStatusAssessment["tone"]): string {
  if (tone === "teal") return "teal-soft";
  if (tone === "blue") return "protein-soft";
  if (tone === "amber") return "amber-soft";
  if (tone === "danger") return "danger-soft";
  return "";
}

function loadPercent(
  latest: { daily: number; acute7d: number; chronic42d: number } | null | undefined,
  status: LoadStatusAssessment | null | undefined,
  refLoad: number,
): { pct: number | null; subtitle: string } {
  if (!latest) return { pct: null, subtitle: "No history yet" };
  if (status?.acwr != null) {
    return {
      pct: Math.round(status.acwr * 100),
      subtitle: "Recent / baseline load",
    };
  }
  return {
    pct: null,
    subtitle: status ? `${status.baselineDays}/${status.requiredDays}d baseline` : "Calibrating baseline",
  };
}

export function TrainingView({
  today,
  timezone = "Europe/London",
  selectedDay,
  strain,
  history30,
  recoveryInsights,
  pulseInsights,
  aiInsights = {},
  strainSettings,
  hevy,
  google,
  openWearables,
  wearableProfile = "full",
  phoneStepsEnabled = false,
  activityRevision,
  widgetLayout,
  onSaveWidgets,
  launchTarget = null,
  onConsumeLaunchTarget,
  onReturnToOrigin,
  busy,
  loading,
  onSelectDay,
  onRecomputeDay,
  onImportHevy,
  onSyncHevy,
  onOpenSettings,
  onOpenPhoneSteps,
}: TrainingViewProps) {
  const [page, setPage] = useState<DrilldownPage>(null);
  const navStackRef = useRef<Array<{ page: DrilldownPage; scrollY: number }>>([]);
  const pendingScrollYRef = useRef<number | null>(null);
  const pendingScrollWalkingRef = useRef(false);
  const walkingChartRef = useRef<HTMLElement | null>(null);

  function pushPage(next: NonNullable<DrilldownPage>) {
    navStackRef.current.push({ page, scrollY: window.scrollY });
    pendingScrollYRef.current = 0;
    setPage(next);
  }

  function popPage() {
    if (navStackRef.current.length === 0 && page?.returnTo && onReturnToOrigin) {
      const origin = page.returnTo;
      setPage(null);
      onReturnToOrigin(origin);
      return;
    }
    const prev = navStackRef.current.pop();
    pendingScrollYRef.current = prev ? prev.scrollY : 0;
    setPage(prev ? prev.page : null);
  }

  function trainingRoot() {
    pendingScrollYRef.current = navStackRef.current[0]?.scrollY ?? 0;
    navStackRef.current = [];
    pendingScrollWalkingRef.current = false;
    setPage(null);
  }
  useSubpageNavigation(page ? { back: popPage, root: trainingRoot } : null);

  const widgetDefaults = resolveWidgetLayout("training", undefined, new Set(["patterns"]));
  const widgets = resolveWidgetLayout("training", widgetLayout, new Set(["patterns"]));
  const walkingHidden = widgets.some(({ id, visible }) => id === "walking" && !visible);

  const [loadPayload, setLoads] = useState<TrainingLoadSummary | null>(null);
  const loads = loadPayload?.to === selectedDay ? loadPayload : null;
  const [loadsBusy, setLoadsBusy] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [historyRange, setHistoryRange] = useState<7 | 30 | 90 | 365>(30);
  const [activityFilter, setActivityFilter] = useState<WorkoutFilter>("all");
  const [visibleWorkoutCount, setVisibleWorkoutCount] = useState(24);
  const [recentWorkouts, setRecentWorkouts] = useState<WorkoutDay[]>([]);
  const [history, setHistory] = useState<{ key: string; days: WorkoutDay[] } | null>(null);
  const [activitiesError, setActivitiesError] = useState("");
  const [activitiesBusy, setActivitiesBusy] = useState(true);
  const [retryActivities, setRetryActivities] = useState(0);
  const [activityDetail, setActivityDetail] = useState<{ key: string; activity?: StrainActivityBreakdown; error?: string }>();
  const [retryDetail, setRetryDetail] = useState(0);
  const recentFrom = addDays(today, -2);
  const historyFrom = addDays(today, 1 - historyRange);
  const viewingHistory = page?.kind === "activities";
  const requestFrom = viewingHistory ? historyFrom : recentFrom;
  const historyKey = `${historyFrom}:${today}:${activityRevision}`;
  const detailDay = page?.kind === "activity" ? page.day ?? selectedDay : null;
  const detailId = page?.kind === "activity" ? page.id : null;
  const cachedDetail = detailDay === strain.day && detailId ? strain.activities.find((activity) => activity.id === detailId) : undefined;
  const detailKey = detailId && detailDay ? `${detailDay}:${detailId}:${activityRevision}` : null;

  const [workoutDetail, setWorkoutDetail] = useState<{
    actId: string;
    report: WorkoutReportPayload;
    shares: WorkoutShareSummary[];
  } | null>(null);
  const [workoutDetailBusy, setWorkoutDetailBusy] = useState(false);
  const [shareSheetOpen, setShareSheetOpen] = useState(false);
  const [workoutNameDraft, setWorkoutNameDraft] = useState<{ id: string; title: string } | null>(null);
  const [workoutNameBusy, setWorkoutNameBusy] = useState(false);
  const [workoutNameError, setWorkoutNameError] = useState("");

  const activeActivityId = page?.kind === "activity" ? page.id : null;
  const activeActivitySourcePair = (() => {
    if (!activeActivityId) return null;
    const idx = activeActivityId.indexOf(":");
    if (idx <= 0) return null;
    const src = activeActivityId.slice(0, idx);
    const sid = activeActivityId.slice(idx + 1);
    if (!src || !sid || src === "hevy" || src === "walking") return null;
    return { actId: activeActivityId, source: src, sessionId: sid };
  })();

  async function saveWorkoutName(title: string) {
    if (!activeActivitySourcePair || workoutNameBusy) return;
    const { actId, source, sessionId } = activeActivitySourcePair;
    setWorkoutNameBusy(true);
    setWorkoutNameError("");
    try {
      const response = await fetch(`/api/workouts/${encodeURIComponent(source)}/${encodeURIComponent(sessionId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayTitle: title }),
      });
      const data = (await response.json()) as { title?: string; message?: string };
      if (!response.ok || !data.title) throw new Error(data.message ?? "Could not save the workout name.");
      const saved = data.title;
      setWorkoutDetail((current) => current?.actId === actId
        ? { ...current, report: { ...current.report, metadata: { ...current.report.metadata, title: saved } } }
        : current);
      setWorkoutNameDraft((current) => current?.id === actId ? null : current);
    } catch (error) {
      setWorkoutNameError(error instanceof Error ? error.message : "Could not save the workout name.");
    } finally {
      setWorkoutNameBusy(false);
    }
  }

  async function loadWorkoutDetail(pair: { actId: string; source: string; sessionId: string }, refreshTelemetry = false, signal?: AbortSignal) {
    setWorkoutDetailBusy(true);
    try {
      const qs = refreshTelemetry ? "?refreshTelemetry=1" : "";
      const res = await fetch(
        `/api/workouts/${encodeURIComponent(pair.source)}/${encodeURIComponent(pair.sessionId)}${qs}`,
        { cache: "no-store", signal },
      );
      if (!res.ok) return;
      const data = (await res.json()) as { report?: WorkoutReportPayload; shares?: WorkoutShareSummary[] };
      if (data.report && !signal?.aborted) {
        setWorkoutDetail({ actId: pair.actId, report: data.report, shares: data.shares ?? [] });
      }
    } catch {
      // Ignore abort or transient fetch failures
    } finally {
      if (!signal?.aborted) setWorkoutDetailBusy(false);
    }
  }

  useEffect(() => {
    if (!activeActivitySourcePair) return;
    if (workoutDetail?.actId === activeActivitySourcePair.actId) return;
    const controller = new AbortController();
    void loadWorkoutDetail(activeActivitySourcePair, false, controller.signal);
    return () => controller.abort();
  }, [activeActivitySourcePair?.actId]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const targetY = pendingScrollYRef.current;
    if (targetY == null) return;
    window.scrollTo({ top: targetY, behavior: "instant" });
    const raf1 = window.requestAnimationFrame(() => {
      if (pendingScrollYRef.current !== null) {
        window.scrollTo({ top: targetY, behavior: "instant" });
        pendingScrollYRef.current = null;
      }
    });
    return () => {
      window.cancelAnimationFrame(raf1);
    };
  }, [page]);

  useEffect(() => {
    if (!launchTarget) return;
    navStackRef.current = [];
    if (launchTarget.kind === "walking-7d") {
      pendingScrollWalkingRef.current = !walkingHidden;
      pendingScrollYRef.current = walkingHidden ? 0 : null;
      setPage(walkingHidden ? { kind: "walking" } : null);
      onConsumeLaunchTarget?.();
      return;
    }
    pendingScrollWalkingRef.current = false;
    pendingScrollYRef.current = 0;
    if (launchTarget.kind === "strain") {
      setPage({ kind: "strain", returnTo: launchTarget.returnTo });
    } else if (launchTarget.kind === "recovery") {
      setPage({ kind: "recovery", returnTo: launchTarget.returnTo });
    } else if (launchTarget.kind === "activity") {
      setPage({
        kind: "activity",
        id: launchTarget.activityId,
        day: launchTarget.day,
        returnTo: launchTarget.returnTo,
      });
    }
    onConsumeLaunchTarget?.();
  }, [launchTarget, onConsumeLaunchTarget, walkingHidden]);

  useEffect(() => {
    if (detailId) return;
    const controller = new AbortController();
    setActivitiesBusy(true);
    setActivitiesError("");
    fetch(`/api/strain?mode=activities&from=${requestFrom}&to=${today}`, { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error("Could not load activities.");
        return (await res.json()) as { days: WorkoutDay[] };
      })
      .then(({ days }) => {
        if (controller.signal.aborted) return;
        setRecentWorkouts(days.filter((day) => day.day >= recentFrom));
        if (viewingHistory) setHistory({ key: historyKey, days });
      })
      .catch(() => { if (!controller.signal.aborted) setActivitiesError("Could not load activities."); })
      .finally(() => { if (!controller.signal.aborted) setActivitiesBusy(false); });
    return () => controller.abort();
  }, [requestFrom, today, recentFrom, viewingHistory, historyKey, retryActivities, detailId]);

  useEffect(() => {
    if (!detailDay || !detailId || !detailKey || cachedDetail) return;
    const controller = new AbortController();
    fetch(`/api/strain?day=${detailDay}`, { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error("Could not load workout details.");
        return (await res.json()) as { strain: DailyStrainView };
      })
      .then(({ strain: detail }) => {
        const activity = detail.activities.find((item) => item.id === detailId);
        if (!controller.signal.aborted) setActivityDetail({ key: detailKey, activity, error: activity ? undefined : "This activity is no longer available." });
      })
      .catch(() => {
        if (!controller.signal.aborted) setActivityDetail({ key: detailKey, error: "Could not load workout details." });
      });
    return () => controller.abort();
  }, [detailDay, detailId, detailKey, cachedDetail, retryDetail]);

  useEffect(() => {
    const controller = new AbortController();
    setLoadsBusy(true);
    setLoads(null);
    setLoadError(null);
    const from = addDays(selectedDay, -55);
    fetch(`/api/strain?loads=1&from=${from}&to=${selectedDay}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => { if (!res.ok) throw new Error(`Training history failed (HTTP ${res.status})`); return await res.json() as TrainingLoadSummary; })
      .then((data) => {
        if (data && !controller.signal.aborted) setLoads(data);
      })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setLoadError(cause instanceof Error ? cause.message : "Training history could not be loaded"); })
      .finally(() => {
        if (!controller.signal.aborted) setLoadsBusy(false);
      });
    return () => controller.abort();
  }, [selectedDay, strain.computedAt]);

  async function handleFileImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    await onImportHevy(text);
  }

  const dayStrain = strain.day === selectedDay ? strain : null;
  const dayActivities = dayStrain?.activities ?? [];
  const walkingActivity = dayActivities.find((activity) => activity.kind === "walking");
  const overall = dayStrain?.overallStrain ?? null;
  const activeAcwr = loads?.cardioStatus?.acwr ?? loads?.muscularStatus?.acwr ?? null;
  const dayPulse = pulseInsights?.day === selectedDay ? pulseInsights : null;
  const dayRecovery = recoveryInsights?.day === selectedDay ? recoveryInsights : null;
  const effectiveRecovery = dayPulse ? dayPulse.recovery.score : dayRecovery?.score;
  const recoveryStateLabel = recoveryAvailabilityLabel(dayPulse?.recovery.availability);
  const target =
    dayPulse?.strainTarget ??
    computeTargetStrain(effectiveRecovery, { acwr: activeAcwr });
  const inZone = overall != null && overall >= target.min && overall <= target.max;
  const overZone = overall != null && overall > target.max;

  const hasHevyData = Boolean(hevy.connected || hevy.workoutCount > 0);
  const wearableConnected = Boolean(google?.connected || openWearables?.connected);
  const isNoWearable = wearableProfile === "none";
  const showRecoveryCard = wearableProfile === "full";
  const showCardioLoad = !isNoWearable;
  const muscularOnly = isNoWearable && (!phoneStepsEnabled || strainSettings?.walkingEnabled === false);
  const showStrainHero = !muscularOnly || hasHevyData;
  const showWalkingChart = !isNoWearable || phoneStepsEnabled;

  useEffect(() => {
    if (!pendingScrollWalkingRef.current || page || loading) return;
    if (!showWalkingChart) {
      pendingScrollWalkingRef.current = false;
      return;
    }
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (walkingChartRef.current) {
          walkingChartRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
          pendingScrollWalkingRef.current = false;
        }
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [page, loading, showWalkingChart]);

  const formattedDate = new Date(`${selectedDay}T12:00:00Z`).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  });

  const trackedCount = loads?.muscleFreshness?.filter((muscle) => muscle.status === "tracked").length ?? 0;
  const calibratingCount = loads?.muscleFreshness?.filter((muscle) => muscle.status === "calibrating").length ?? 0;
  const unknownCount = loads?.muscleFreshness?.filter((muscle) => muscle.status === "unknown").length ?? 0;

  const stateCounts = { worked: 0, resting: 0, rested: 0, none: 0 };
  for (const muscle of loads?.muscleFreshness ?? []) stateCounts[muscleState(muscle)] += 1;
  const anyMuscleHistory = stateCounts.worked + stateCounts.resting + stateCounts.rested > 0;
  const muscleSubtitle = anyMuscleHistory
    ? `${stateCounts.worked} worked recently · ${stateCounts.resting} resting · ${stateCounts.rested} rested`
    : `${stateCounts.none} no history`;

  const stepGoal = strainSettings?.dailyStepGoal ?? DEFAULT_DAILY_STEP_GOAL;
  const stepsByDay = new Map((history30?.days ?? []).map((d) => [d.day, d.energy?.steps ?? null]));
  if (walkingActivity?.walkingDetail?.totalSteps != null && (!(isNoWearable && phoneStepsEnabled) || !stepsByDay.has(selectedDay))) {
    stepsByDay.set(selectedDay, walkingActivity.walkingDetail.totalSteps);
  }
  const walkingWeek = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(selectedDay, i - 6);
    return {
      day,
      label: new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short" }),
      steps: stepsByDay.get(day) ?? null,
    };
  });
  const loggedWalkDays = walkingWeek.filter((d) => d.steps != null);
  const avgSteps = loggedWalkDays.length ? Math.round(loggedWalkDays.reduce((s, d) => s + (d.steps ?? 0), 0) / loggedWalkDays.length) : null;
  const priorWalkDays = Array.from({ length: 7 }, (_, i) => stepsByDay.get(addDays(selectedDay, i - 13)))
    .filter((steps): steps is number => steps != null);
  const priorAvgSteps = priorWalkDays.length >= 3 ? Math.round(priorWalkDays.reduce((sum, steps) => sum + steps, 0) / priorWalkDays.length) : null;
  const goalDays = loggedWalkDays.filter((d) => (d.steps ?? 0) >= stepGoal).length;
  const peakSteps = loggedWalkDays.length ? Math.max(...loggedWalkDays.map((d) => d.steps ?? 0)) : null;
  const walkingChart = (
    <section
      id="walking-last-7-days"
      ref={(node) => {
        if (!page) walkingChartRef.current = node;
      }}
      className="card"
      style={{ display: "grid", gap: ".5rem", scrollMarginTop: "1rem" }}
      aria-label="7-day walking steps"
    >
      <div className="split-row">
        <span className="eyebrow">Walking · last 7 days</span>
        {!loggedWalkDays.length ? <span className="pill">No steps</span> : stepGoal > 0 && <span className="pill">{goalDays}/{loggedWalkDays.length} hit goal</span>}
      </div>
      {loggedWalkDays.length ? (
        <>
          <div className="chart" style={{ height: 150 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={walkingWeek} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} width={42} />
                <Tooltip formatter={(v) => (v == null ? "No data" : `${Number(v).toLocaleString("en-GB")} steps`)} />
                {stepGoal > 0 && <ReferenceLine y={stepGoal} stroke="var(--amber)" strokeDasharray="4 4" />}
                <Bar dataKey="steps" name="Steps" radius={[5, 5, 0, 0]} isAnimationActive={false}>
                  {walkingWeek.map((d) => <Cell key={d.day} fill={stepGoal > 0 && (d.steps ?? 0) >= stepGoal ? "#14b8a6" : "#6366f1"} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="chart-takeaway is-info">
            Avg {avgSteps?.toLocaleString("en-GB")} steps/day{stepGoal > 0 && ` · ${goalDays}/${loggedWalkDays.length} days hit ${stepGoal.toLocaleString("en-GB")}`} · Peak {peakSteps?.toLocaleString("en-GB")}
          </div>
          {selectedDay < today && loggedWalkDays.length >= 3 && priorAvgSteps != null && <p className="metric-provenance">
            Previous week averaged {priorAvgSteps.toLocaleString("en-GB")} steps across {priorWalkDays.length} recorded days.
          </p>}
        </>
      ) : (
        <>
          <p className="empty">No step data in the last 7 days.</p>
          {isNoWearable && <button type="button" className="secondary compact" style={{ justifySelf: "start" }}
            onClick={onOpenPhoneSteps}>Phone steps settings</button>}
        </>
      )}
    </section>
  );

  // ===========================================================================
  // FULL-PAGE BEVEL DRILL-DOWN VIEWS
  // ===========================================================================
  const recentDays = Array.from({ length: 3 }, (_, offset) => {
    const day = addDays(today, -offset);
    return {
      day,
      activities: recentWorkouts.find((entry) => entry.day === day)?.activities ?? [],
      steps: (day === strain.day ? strain.totalSteps : null) ?? history30?.days.find((entry) => entry.day === day)?.energy?.steps ?? null,
    };
  });

  const activityErrorMessage = <div className="split-row" role="alert">
    <p className="metric-provenance">{activitiesError}</p>
    <button type="button" className="secondary compact" onClick={() => setRetryActivities((retry) => retry + 1)}>Retry</button>
  </div>;

  function workoutRow(day: string, workout: WorkoutSummary, fromHistory = false) {
    const cleanTitle = formatWorkoutTitle(workout.title, workout.exerciseType, workout.displayTitle);
    return (
      <button key={`${day}:${workout.id}`} type="button" className="compact-row-btn workout-row"
        onClick={() => pushPage({ kind: "activity", id: workout.id, workout, day, fromHistory })}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: ".4rem", flexWrap: "wrap" }}>
            <strong>{cleanTitle}</strong>
            <WorkoutSourceBadge source={workout.source} id={workout.id} size={13} />
          </div>
          <div className="meal-meta">
            {fromHistory && <span>{workoutDayLabel(day)}</span>}
            {workout.durationSeconds != null && <span>{workoutDuration(workout.durationSeconds)}</span>}
            {workout.distanceMeters != null && workout.distanceMeters > 0 && <span>{(workout.distanceMeters / 1000).toFixed(2)} km</span>}
          </div>
        </div>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    );
  }

  const walkingLoad = dayStrain && walkingActivity?.status === "complete" ? computeWalkingContribution({
    totalSteps: dayStrain.totalSteps,
    verifiedWorkoutSteps: dayStrain.excludedWorkoutSteps,
    hasWorkoutOnDay: false,
  }, dayStrain.settingsSnapshot).cWalk : 0;
  const strainPoints = dayStrain && overall != null
    ? computeCompositeStrain(dayStrain.cRaw, dayStrain.mRaw, walkingLoad).attribution
    : null;
  const strainMetrics = [
    { label: "Muscular", points: muscularOnly ? dayStrain?.muscularStrain : strainPoints?.muscularPoints, color: "var(--purple)" },
    ...(showCardioLoad || (!muscularOnly && Boolean(strainPoints?.cardioPoints)) ? [{ label: "Cardio", points: strainPoints?.cardioPoints, color: "var(--blue)" }] : []),
    ...(showWalkingChart ? [{
      label: "Walking", points: walkingActivity && walkingActivity.status !== "incomplete" ? dayStrain?.walkingPoints : null, color: "var(--teal)",
    }] : []),
  ];
  const splitTotal = strainMetrics.reduce((total, { points }) => total + (points ?? 0), 0);
  const strainBreakdown = splitTotal > 0 && (
    <div className="training-strain-breakdown">
      <div className="strain-split-bar" aria-hidden="true">
        {strainMetrics.map(({ label, points, color }) => <i key={label} style={{ width: `${(points ?? 0) / splitTotal * 100}%`, background: color }} />)}
      </div>
      <div className="strain-split-legend">
        {strainMetrics.map(({ label, points }) => (
          <span key={label}>{label} {points == null ? "—" : `${Math.round(points / splitTotal * 100)}%`}</span>
        ))}
      </div>
    </div>
  );
  const strainScore = muscularOnly ? dayStrain?.muscularStrain ?? null : overall;
  const guideAvailable = showRecoveryCard && effectiveRecovery != null;
  const recoveryBand = dayPulse?.recovery.band ?? dayRecovery?.band;
  const recoveryStatus = effectiveRecovery == null
    ? selectedDay < today ? "No recovery score" : recoveryStateLabel
    : recoveryBand === "optimal" ? "Optimal" : recoveryBand === "moderate" ? "Moderate" : "Strained";

  const manualStrainInsight = strainFocus(overall, guideAvailable ? target.max : null);
  const recoveryInsight = recoveryFocus(dayPulse?.healthMonitor);
  const aiStrainInsight = insightForDay(aiInsights, "strain", selectedDay);
  const aiRecoveryInsight = insightForDay(aiInsights, "recovery", selectedDay);
  const aiWorkoutInsight = insightForDay(aiInsights, "workouts", today);
  const aiCardioInsight = insightForDay(aiInsights, "cardio", selectedDay);
  const aiMuscularInsight = insightForDay(aiInsights, "muscular", selectedDay);
  const aiStepsInsight = insightForDay(aiInsights, "steps", selectedDay);
  const strainHasInsight = Boolean(aiStrainInsight);
  const recoveryHasInsight = Boolean(aiRecoveryInsight);
  const trainingDestinations = { strain: "strain", recovery: "recovery", cardio: "cardio", muscular: "muscular", steps: "walking", workouts: "activities" } as const;
  const trainingInsight = latestInsightForDay(aiInsights, ["strain", "recovery", "cardio", "muscular", "steps", "workouts"], selectedDay);
  const strainSummary = <>
    <div className="training-score-layout">
      <BevelScoreRing
        label={muscularOnly ? "Muscular Strain" : "Overall Strain"}
        value={strainScore} displayText={strainScore?.toFixed(1)} pct={strainScore ?? 0}
        color="var(--strain-color)" size={110} strokeWidth={9.5}
        targetRange={guideAvailable ? [target.min, target.max] : null}
        sublabel={muscularOnly ? "Hevy lifting sessions" : guideAvailable ? target.label : undefined}
        hasInsight={!page && strainHasInsight}
      />
      <div className="training-score-metrics">
        {strainMetrics.map(({ label, points, color }) => (
          <div className="stat-mini" key={label}>
            <span>{label}</span>
            <strong className="num" style={{ color }}>{points == null ? "—" : points.toFixed(1)}</strong>
          </div>
        ))}
      </div>
    </div>
    {strainBreakdown}
    {guideAvailable && <div className="training-guide">
      <span className={`pill ${inZone ? "teal-soft" : overZone ? "amber-soft" : ""}`}>Strain Guide {target.min}–{target.max}</span>
    </div>}
  </>;
  const recoveryMetrics = dayRecovery?.metrics;
  const recoverySummary = (
    <div className="training-score-layout">
      <BevelScoreRing label="Recovery" value={effectiveRecovery ?? null}
        displayText={effectiveRecovery == null ? "—" : `${Math.round(effectiveRecovery)}%`}
        pct={effectiveRecovery ?? 0} color={recoveryIndicatorColor[recoveryBand ?? "unavailable"]} size={110} strokeWidth={9.5}
        sublabel={recoveryStatus} hasInsight={!page && recoveryHasInsight} />
      <div className="training-score-metrics">
        <div className="stat-mini"><span>Sleep</span><strong className="num">{fmtSleep(recoveryMetrics?.sleepMinutes ?? null)}</strong></div>
        <div className="stat-mini"><span title="Resting heart rate">RHR</span><strong className="num">
          {recoveryMetrics?.restingHrBpm != null ? `${Math.round(recoveryMetrics.restingHrBpm)} bpm` : "—"}
        </strong></div>
        <div className="stat-mini"><span>HRV</span><strong className="num">
          {recoveryMetrics?.hrvRmssdMs != null ? `${Math.round(recoveryMetrics.hrvRmssdMs)} ms` : "—"}
        </strong></div>
      </div>
    </div>
  );

  if (page && page.kind !== "widgets") {
    const backHeader = (title: string, badge?: React.ReactNode, onBack: () => void = popPage) => (
      <div className="page-header sticky-subpage-header" style={{ marginBottom: ".2rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: ".6rem", width: "100%", justifyContent: "space-between" }}>
          <button
            type="button"
            className="secondary compact"
            onClick={onBack}
            style={{ minHeight: "36px", padding: ".25rem .7rem" }}
          >
            <ArrowLeft size={16} /> Back
          </button>
          <h1 style={{ fontSize: "1.2rem", margin: 0, letterSpacing: "-0.02em", flex: 1, textAlign: "center" }}>
            {title}
          </h1>
          <div style={{ minWidth: "60px", display: "flex", justifyContent: "flex-end" }}>
            {badge}
          </div>
        </div>
      </div>
    );

    if (page.kind === "walking") {
      return <>{backHeader("Walking & Steps")}<AiInsightNote insight={aiStepsInsight} />{walkingChart}</>;
    }

    if (page.kind === "strain") {
      const contributing = dayActivities.filter(
        (a) => a.kind !== "walking" || a.walkingDetail?.totalSteps != null || a.overallPointsContribution > 0,
      );
      return (
        <>
          {backHeader(selectedDay === today ? "Today's Strain" : `Strain · ${formattedDate}`)}
          <section className="card training-score-card" aria-label="Strain breakdown">
            {strainSummary}
            {manualStrainInsight && <InsightNote insight={manualStrainInsight} />}
            <AiInsightNote insight={aiStrainInsight} />
            {showRecoveryCard && !guideAvailable && <p className="metric-provenance">A personalised guide needs a recovery score.</p>}
            {showRecoveryCard && <details className="training-guide-explanation">
              <summary>How’s the Strain Guide calculated?</summary>
              {target.label === "Manage load" && <p>Recent load is up, so today’s guide is lower.</p>}
              <p>FitnessTrackr uses your recovery and your recorded strain over the previous 14 days to estimate a range. When enough training history is available, it compares recent load with your longer-term baseline and can lower the guide after a jump in load.</p>
            </details>}
          </section>

          <section className="card" style={{ display: "grid", gap: ".25rem" }} aria-label="Contributing activities">
            <div className="split-row" style={{ marginBottom: ".2rem" }}>
              <span className="eyebrow">Contributing activities</span>
              <span style={{ fontSize: ".74rem", color: "var(--muted)" }}>{formattedDate}</span>
            </div>
            {contributing.length === 0 ? (
              <p className="empty" style={{ padding: ".4rem 0", fontSize: ".82rem" }}>
                No contributing workouts or steps recorded for {formattedDate}.
              </p>
            ) : (
              contributing.map((act) => {
                const titleText = act.kind === "walking" ? "Daily walking" : formatWorkoutTitle(act.title, act.exerciseType, act.displayTitle);
                return (
                  <button
                    key={act.id}
                    type="button"
                    className="compact-row-btn"
                    onClick={() => pushPage({ kind: "activity", id: act.id, day: selectedDay })}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: ".4rem", flexWrap: "wrap" }}>
                        <strong>{titleText}</strong>
                        <WorkoutSourceBadge source={act.source} id={act.id} size={13} />
                      </div>
                      <div className="meal-meta">
                        {act.kind === "walking" && act.walkingDetail?.totalSteps != null && (
                          <span className="num">{act.walkingDetail.totalSteps.toLocaleString("en-GB")} steps</span>
                        )}
                        {act.durationSeconds != null && act.durationSeconds > 0 && (
                          <span>{workoutDuration(act.durationSeconds)}</span>
                        )}
                        {act.avgHrBpm != null && <span className="num">Avg {Math.round(act.avgHrBpm)} bpm</span>}
                        {act.mRaw > 0 && <span className="num">Muscular {act.mRaw}</span>}
                        {act.cRaw > 0 && <span className="num">TRIMP {act.cRaw}</span>}
                      </div>
                    </div>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: ".35rem", flexShrink: 0 }}>
                      <strong className="num">
                        {act.kind === "walking" && act.status === "incomplete"
                          ? "—"
                          : `+${act.overallPointsContribution.toFixed(1)}`}
                      </strong>
                      <ChevronRight size={16} style={{ color: "var(--muted)" }} />
                    </div>
                  </button>
                );
              })
            )}
          </section>

          {showRecoveryCard && (
            <button
              type="button"
              className="card card-interactive split-row"
              onClick={() => pushPage({ kind: "recovery" })}
              style={{ width: "100%", textAlign: "left" }}
            >
              <div>
                <span className="eyebrow">Recovery</span>
                <div style={{ fontSize: ".82rem", color: "var(--muted)", marginTop: ".1rem" }}>
                  {effectiveRecovery != null
                    ? `${Math.round(effectiveRecovery)}% readiness · Target strain ${target.min}–${target.max}`
                    : "Open Recovery readiness breakdown"}
                </div>
              </div>
              <ChevronRight size={16} style={{ color: "var(--muted)", flexShrink: 0 }} />
            </button>
          )}
        </>
      );
    }

    if (page.kind === "muscular") {
      const status = loads?.muscularStatus;
      const mPct = loadPercent(loads?.latestMuscular, status, 9);
      return (
        <>
          {backHeader(
            "Muscular Load",
            status && <span className={`pill ${statusPillClass(status.tone)}`}>{status.label}</span>,
          )}
          <AiInsightNote insight={aiMuscularInsight} />
          <section className="card" style={{ display: "grid", gap: ".75rem" }}>
            <div className="split-row">
              <div>
                <span className="eyebrow">Muscular Load</span>
                <h2 style={{ margin: ".15rem 0 0", fontSize: "1.55rem", letterSpacing: "-0.03em" }}>
                  <span className="num">{mPct.pct != null ? `${mPct.pct}%` : "—"}</span>
                  <span className="muted" style={{ fontSize: ".85rem", fontWeight: 500, marginLeft: ".45rem" }}>
                    {mPct.subtitle}
                  </span>
                </h2>
              </div>
              <button
                type="button"
                className="secondary compact"
                disabled={busy}
                onClick={() => void onSyncHevy()}
              >
                <RefreshCw size={13} /> Sync Hevy
              </button>
            </div>
            {status && <p style={{ fontSize: ".82rem", color: "var(--muted)", margin: 0 }}>{status.guidance}</p>}

            {loads?.latestMuscular ? (
              <>
                <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
                  <div className="energy-cell">
                    <span>Today</span>
                    <strong className="num">{Math.min(100, Math.round(100 * (1 - Math.exp(-loads.latestMuscular.daily / 18))))}%</strong>
                  </div>
                  <div className="energy-cell">
                    <span>7d Load</span>
                    <strong className="num">{mPct.pct != null ? `${mPct.pct}%` : "—"}</strong>
                  </div>
                  <div className="energy-cell">
                    <span>Reference band</span>
                    <strong className="num">85–130%</strong>
                  </div>
                </div>
                {loads.muscularSeries.length > 1 && (
                  <div className="chart" style={{ height: 210 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={loads.muscularSeries.slice(-28)}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis dataKey="day" tickFormatter={(d: string) => d.slice(5)} tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} width={32} />
                        <Tooltip />
                        <Bar dataKey="rawLoad" name="Daily load" fill="var(--purple)" fillOpacity={0.35} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                        <Area
                          type="monotone"
                          dataKey="optimalMax"
                          name="Illustrative reference ceiling"
                          stroke="none"
                          fill="var(--purple-soft, rgba(124,58,237,0.14))"
                          fillOpacity={0.4}
                        />
                        <Line type="monotone" dataKey="acute7d" name="7d Acute" stroke="var(--purple)" dot={false} strokeWidth={2.5} />
                        <Line type="monotone" dataKey="chronic42d" name="42d Chronic" stroke="var(--accent)" dot={false} strokeWidth={2} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </>
            ) : (
              <p className="empty">No muscular training history synced yet.</p>
            )}
          </section>

          {loads?.muscleFreshness?.length ? (
            <section className="card" style={{ display: "grid", gap: ".65rem" }}>
              <div className="split-row">
                <h2 style={{ fontSize: "1rem", margin: 0 }}>Muscle Training Map</h2>
                <span className="pill">Hevy</span>
              </div>
              <MuscleFreshnessMap entries={loads.muscleFreshness} />
            </section>
          ) : null}
        </>
      );
    }

    if (page.kind === "cardio") {
      const status = loads?.cardioStatus;
      const cPct = loadPercent(loads?.latestCardio, status, 70);
      return (
        <>
          {backHeader(
            "Cardio Load",
            status && <span className={`pill ${statusPillClass(status.tone)}`}>{status.label}</span>,
          )}
          <AiInsightNote insight={aiCardioInsight} />
          <section className="card" style={{ display: "grid", gap: ".75rem" }}>
            <div>
              <span className="eyebrow">Cardio Load</span>
              <h2 style={{ margin: ".15rem 0 0", fontSize: "1.55rem", letterSpacing: "-0.03em" }}>
                <span className="num">{cPct.pct != null ? `${cPct.pct}%` : "—"}</span>
                <span className="muted" style={{ fontSize: ".85rem", fontWeight: 500, marginLeft: ".45rem" }}>
                  {cPct.subtitle}
                </span>
              </h2>
            </div>
            {status && <p style={{ fontSize: ".82rem", color: "var(--muted)", margin: 0 }}>{status.guidance}</p>}

            {loads?.latestCardio ? (
              <>
                <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
                  <div className="energy-cell">
                    <span>Today</span>
                    <strong className="num">{Math.min(100, Math.round(100 * (1 - Math.exp(-loads.latestCardio.daily / 220))))}%</strong>
                  </div>
                  <div className="energy-cell">
                    <span>7d Load</span>
                    <strong className="num">{cPct.pct != null ? `${cPct.pct}%` : "—"}</strong>
                  </div>
                  <div className="energy-cell">
                    <span>Reference band</span>
                    <strong className="num">85–130%</strong>
                  </div>
                </div>
                {loads.cardioSeries.length > 1 && (
                  <div className="chart" style={{ height: 220 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={loads.cardioSeries.slice(-28)}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis dataKey="day" tickFormatter={(d: string) => d.slice(5)} tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} width={32} />
                        <Tooltip />
                        <Bar dataKey="rawLoad" name="Daily load" fill="var(--blue)" fillOpacity={0.35} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                        <Area
                          type="monotone"
                          dataKey="optimalMax"
                          name="Illustrative reference ceiling"
                          stroke="none"
                          fill="var(--teal-soft)"
                          fillOpacity={0.4}
                        />
                        <Line type="monotone" dataKey="acute7d" name="7d Acute" stroke="var(--blue)" dot={false} strokeWidth={2.5} />
                        <Line type="monotone" dataKey="chronic42d" name="42d Chronic" stroke="var(--teal)" dot={false} strokeWidth={2} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </>
            ) : (
              <p className="empty">No cardio history synced yet.</p>
            )}
          </section>
        </>
      );
    }

    if (page.kind === "muscles") {
      return (
        <>
          {backHeader("Muscle Training")}
          <section className="card" style={{ display: "grid", gap: ".75rem" }}>
            <MuscleFreshnessMap entries={loads?.muscleFreshness ?? []} />
          </section>
        </>
      );
    }

    if (page.kind === "recovery") {
      const drivers = dayPulse?.recovery.drivers ?? [];
      return (
        <>
          {backHeader("Recovery")}
          <section className="card training-score-card" aria-label="Recovery Insights">
            {recoverySummary}
            {recoveryInsight && <InsightNote insight={recoveryInsight} />}
            <AiInsightNote insight={aiRecoveryInsight} />
            {effectiveRecovery == null && <p className="metric-provenance">A recovery score needs completed sleep and enough wearable data.</p>}
            <details className="training-guide-explanation">
              <summary>How is Recovery calculated?</summary>
              <p>FitnessTrackr compares your sleep with your goal, and your HRV and resting heart rate with your usual readings. HRV carries the most weight when it’s available. Breathing rate and skin temperature can also contribute if there’s enough data for a baseline.</p>
              <p>The score needs completed sleep and at least one heart-rate signal. FitnessTrackr uses the readings available and refines your baseline as you sync more nights.</p>
              {drivers.length > 0 && <dl className="recovery-baseline-list">
                {drivers.filter((driver) => driver.baselineText).map((driver) => (
                  <div className="split-row" key={driver.key}><dt>{driver.label}</dt><dd>{driver.baselineText}</dd></div>
                ))}
              </dl>}
            </details>
          </section>

          {dayPulse && dayPulse.healthMonitor.availableCount > 0 && (
            <details className="card training-guide-explanation">
              <summary>Health monitor and usual ranges</summary>
              <div className="split-row">
                <span className="eyebrow">5 vitals</span>
                <span className={`pill ${dayPulse.healthMonitor.status === "elevated" ? "danger-soft" : dayPulse.healthMonitor.status === "watch" ? "amber-soft" : dayPulse.healthMonitor.status === "nominal" ? "teal-soft" : ""}`}>
                  {dayPulse.healthMonitor.status}
                </span>
              </div>
              <p style={{ fontSize: ".78rem", margin: 0 }}>{dayPulse.healthMonitor.note}</p>
              <div style={{ display: "grid", gap: ".3rem" }}>
                {dayPulse.healthMonitor.vitals.map((v) => (
                  <div key={v.key} className="split-row" style={{ fontSize: ".8rem" }}>
                    <span>{v.key === "restingHr" ? "RHR" : v.label}</span>
                    <span className="num">
                      <strong>{v.valueText}</strong>
                      {v.rangeText ? <span style={{ color: "var(--muted)" }}> · {v.rangeText}</span> : <span style={{ color: "var(--muted)" }}> · {v.status === "calibrating" ? "Calibrating baseline" : "No observation"}</span>}
                    </span>
                    {(v.status === "high" || v.status === "low") && <InsightBadge label={v.status === "high" ? "Above range" : "Below range"} tone="attention" />}
                  </div>
                ))}
              </div>
            </details>
          )}

          {dayPulse?.forecast.predictedScore != null && (
            <section className="card" style={{ display: "grid", gap: ".3rem" }}>
              <div className="split-row">
                <span className="eyebrow">Future readiness scenario</span>
                <strong className="num" style={{ color: "var(--accent)" }}>
                  {dayPulse.forecast.predictedScore}% ({dayPulse.forecast.low}–{dayPulse.forecast.high}%)
                </strong>
              </div>
              <p style={{ fontSize: ".78rem", margin: 0 }}>{dayPulse.forecast.summary}</p>
            </section>
          )}
        </>
      );
    }

    if (page.kind === "activities") {
      const days = history?.key === historyKey ? history.days : [];
      const rows = days.slice().reverse().flatMap(({ day, activities }) =>
        activities.filter((workout) => matchesWorkoutFilter(workout, activityFilter)).map((workout) => ({ day, workout })),
      );
      return (
        <>
          {backHeader("Workout trends")}
          <AiInsightNote insight={aiWorkoutInsight} />
          <div className="workout-history-controls">
            <label>Activity type
              <select value={activityFilter} onChange={(event) => {
                setActivityFilter(event.target.value as WorkoutFilter);
                setVisibleWorkoutCount(24);
              }}>
                {workoutFilters.map(([type, label]) => <option key={type} value={type}>{label}</option>)}
              </select>
            </label>
            <div className="segments" role="group" aria-label="Workout history range">
              {([7, 30, 90, 365] as const).map((range, index) => (
                <button key={range} type="button" aria-pressed={historyRange === range} onClick={() => {
                  setHistoryRange(range);
                  setVisibleWorkoutCount(24);
                }}>
                  {["7D", "30D", "3M", "1Y"][index]}
                </button>
              ))}
            </div>
          </div>
          {activitiesError ? activityErrorMessage : activitiesBusy && !days.length ? (
            <p className="empty" role="status">Loading workouts…</p>
          ) : rows.length === 0 ? (
            <p className="card empty">No matching workouts in this range.</p>
          ) : (
            <>
              <WorkoutTrends days={days} from={historyFrom} to={today} daily={historyRange === 7}
                filter={activityFilter} workouts={rows.map(({ workout }) => workout)} />
              <section className="card recent-workouts" aria-label="Workout history">
                <h2>Workout history</h2>
                {rows.slice(0, visibleWorkoutCount).map(({ day, workout }) => workoutRow(day, workout, true))}
                {rows.length > visibleWorkoutCount && <button type="button" className="secondary compact"
                  onClick={() => setVisibleWorkoutCount((count) => count + 24)}>Show more workouts</button>}
              </section>
            </>
          )}
        </>
      );
    }

    if (page.kind === "activity") {
      const loaded = activityDetail?.key === detailKey ? activityDetail : undefined;
      const act = cachedDetail ?? loaded?.activity;
      const workout = page.workout;
      const goBack = popPage;
      const actDateLabel = page.day
        ? new Date(`${page.day}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" })
        : formattedDate;
      if (act?.kind === "walking") {
        const steps = act.walkingDetail;
        return <>
          {backHeader("Daily Walking", undefined, goBack)}
          <section className="card" aria-label="Daily steps" style={{ display: "grid", gap: ".55rem" }}>
            <div className="split-row">
              <span>{actDateLabel}</span>
              {steps?.totalSteps != null && <small>{act.source}</small>}
            </div>
            {steps?.totalSteps == null ? <p className="metric-provenance">No step data for this day.</p> : <>
              <div className="reading" style={{ margin: 0 }}>{steps.totalSteps.toLocaleString("en-GB")} <small>total steps</small></div>
              {steps.excludedWorkoutSteps != null && steps.excludedWorkoutSteps > 0 && <div className="split-row">
                <span>Workout steps excluded from Strain</span>
                <strong className="num">{steps.excludedWorkoutSteps.toLocaleString("en-GB")}</strong>
              </div>}
              <div className="split-row">
                <span>Steps eligible for Strain</span>
                <strong className="num">{steps.eligibleSteps?.toLocaleString("en-GB") ?? "—"}</strong>
              </div>
              {act.status === "complete" ? <div className="split-row">
                <span>Walking Strain threshold</span>
                <strong className="num">{steps.threshold > 0 ? `${steps.threshold.toLocaleString("en-GB")} steps` : "None"}</strong>
              </div> : <p className="metric-provenance">{act.status === "disabled" ? "Walking Strain is turned off." : "Workout step data is missing, so eligible steps are unavailable."}</p>}
            </>}
          </section>
          {walkingChart}
        </>;
      }
      if (!act) {
        return <>
          {backHeader(workout?.title ?? "Daily Walking", undefined, goBack)}
          {workout && workoutStats(workout, actDateLabel)}
          {loaded?.error ? <div className="card split-row" role="alert">
            <span>{loaded.error}</span>
            <button type="button" className="secondary compact" onClick={() => {
              setActivityDetail(undefined);
              setRetryDetail((retry) => retry + 1);
            }}>Retry</button>
          </div> : <p className="empty" role="status">Loading activity details…</p>}
        </>;
      }
      if (act) {
        const groupedExercises = new Map<string, NonNullable<StrainActivityBreakdown["sets"]>>();
        for (const s of act.sets ?? []) {
          const list = groupedExercises.get(s.exerciseTitle) ?? [];
          list.push(s);
          groupedExercises.set(s.exerciseTitle, list);
        }
        const loadedDetail = workoutDetail?.actId === act.id ? workoutDetail : null;
        return (
          <>
            {backHeader(
              loadedDetail?.report.metadata.title ?? formatWorkoutTitle(act.title, act.exerciseType, act.displayTitle),
              loadedDetail ? (
                <div style={{ display: "flex", gap: ".35rem" }}>
                  <button type="button" className="secondary compact" aria-label="Edit workout name"
                    onClick={() => {
                      setWorkoutNameError("");
                      setWorkoutNameDraft({ id: act.id, title: loadedDetail.report.metadata.title });
                    }}>
                    <Pencil size={15} />
                  </button>
                  <button type="button" className="btn-indigo compact" onClick={() => setShareSheetOpen(true)}>
                    <Share2 size={14} /> Share
                  </button>
                </div>
              ) : undefined,
              () => {
                setShareSheetOpen(false);
                setWorkoutNameDraft(null);
                goBack();
              },
            )}
            {workoutNameDraft?.id === act.id && (
              <form className="card" style={{ display: "grid", gap: ".5rem", marginBottom: ".5rem" }}
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveWorkoutName(workoutNameDraft.title);
                }}>
                <label htmlFor="workout-name">Workout name</label>
                <input id="workout-name" maxLength={200} value={workoutNameDraft.title} autoFocus
                  placeholder="Default workout name" disabled={workoutNameBusy}
                  onChange={(event) => setWorkoutNameDraft({ id: act.id, title: event.target.value })} />
                <div className="button-row">
                  <button type="submit" className="primary compact" disabled={workoutNameBusy}>Save name</button>
                  <button type="button" className="secondary compact" disabled={workoutNameBusy}
                    onClick={() => setWorkoutNameDraft(null)}>Cancel</button>
                  <button type="button" className="secondary compact" disabled={workoutNameBusy}
                    onClick={() => void saveWorkoutName("")}>Reset name</button>
                </div>
                {workoutNameError && <p role="alert" className="metric-provenance">{workoutNameError}</p>}
              </form>
            )}
            {workoutStats({ ...act, kind: act.kind === "strength" ? "strength" : "cardio", exerciseType: workout?.exerciseType ?? act.exerciseType ?? "" }, actDateLabel)}
            <section className="card" style={{ display: "grid", gap: ".75rem" }}>
              <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
                <div className="energy-cell">
                  <span>Strain points</span>
                  <strong className="num">{act.status === "incomplete" ? "—" : `+${act.overallPointsContribution.toFixed(1)}`}</strong>
                </div>
                <div className="energy-cell">
                  <span>Muscular</span>
                  <strong className="num">{act.mRaw > 0 ? act.mRaw : "—"}</strong>
                </div>
                <div className="energy-cell">
                  <span>Cardio TRIMP</span>
                  <strong className="num">{act.cRaw > 0 ? act.cRaw : "—"}</strong>
                </div>
              </div>

              {!loadedDetail && act.hrSeries && act.hrSeries.length > 1 && (
                <div>
                  <span className="eyebrow">Heart Rate ({act.avgHrBpm != null ? `Avg ${act.avgHrBpm} bpm` : "Timeline"})</span>
                  <div className="chart" style={{ height: 170, marginTop: ".35rem" }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={act.hrSeries.map((p) => ({ time: new Date(p.recordedAt).toLocaleTimeString("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit" }), bpm: p.bpm }))}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis dataKey="time" tick={{ fontSize: 10 }} />
                        <YAxis domain={["dataMin - 10", "dataMax + 10"]} tick={{ fontSize: 10 }} width={32} />
                        <Tooltip />
                        <Area type="monotone" dataKey="bpm" stroke="var(--danger-fg)" fill="var(--danger-bg)" strokeWidth={2} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {!loadedDetail && act.trimpZones && act.trimpZones.some((z) => z.minutes > 0) && (
                <div className="energy-strip" style={{ marginTop: 0 }}>
                  {act.trimpZones.map((z) => (
                    <div className="energy-cell" key={z.zone}>
                      <span>Z{z.zone}</span>
                      <strong className="num">{z.minutes.toFixed(0)}m</strong>
                    </div>
                  ))}
                </div>
              )}

              {dayPulse?.workoutHrrById[act.id] && (() => {
                const hrr = dayPulse.workoutHrrById[act.id];
                return (
                  <div className="energy-strip" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginTop: 0 }}>
                    <div className="energy-cell">
                      <span>HRR 1m</span>
                      <strong className="num" style={{ color: "var(--recovery-color)" }}>
                        {hrr.after1Minute != null ? `−${hrr.after1Minute} bpm` : "—"}
                      </strong>
                    </div>
                    <div className="energy-cell">
                      <span>HRR 2m</span>
                      <strong className="num">
                        {hrr.after2Minutes != null ? `−${hrr.after2Minutes} bpm` : "—"}
                      </strong>
                    </div>
                    <div className="energy-cell">
                      <span>Peak End HR</span>
                      <strong className="num">{hrr.endHr} bpm</strong>
                    </div>
                  </div>
                );
              })()}

              {act.notes.map((n, idx) => (
                <p key={idx} style={{ fontSize: ".76rem", color: "var(--muted)", margin: 0 }}>{n}</p>
              ))}
            </section>

            {activeActivitySourcePair && workoutDetailBusy && !loadedDetail && (
              <p className="card" role="status">Loading workout telemetry, splits &amp; sharing tools…</p>
            )}

            {loadedDetail && activeActivitySourcePair && (
              <>
                <WorkoutReportView
                  mode="owner"
                  report={loadedDetail.report}
                  refreshingTelemetry={workoutDetailBusy}
                  onRefreshTelemetry={async () => {
                    await loadWorkoutDetail(activeActivitySourcePair, true);
                  }}
                  onSaveNotes={async (notes) => {
                    const res = await fetch(
                      `/api/workouts/${encodeURIComponent(activeActivitySourcePair.source)}/${encodeURIComponent(activeActivitySourcePair.sessionId)}`,
                      {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(notes),
                      },
                    );
                    if (res.ok) {
                      const data = (await res.json()) as { notes?: WorkoutReportPayload["notes"] };
                      setWorkoutDetail((cur) =>
                        cur && cur.actId === act.id
                          ? { ...cur, report: { ...cur.report, notes: data.notes ?? null } }
                          : cur,
                      );
                    }
                  }}
                  onAddMarker={async (input) => {
                    const res = await fetch(
                      `/api/workouts/${encodeURIComponent(activeActivitySourcePair.source)}/${encodeURIComponent(activeActivitySourcePair.sessionId)}/markers`,
                      {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(input),
                      },
                    );
                    if (!res.ok) return null;
                    const data = (await res.json()) as { marker?: WorkoutReportPayload["markers"][number] };
                    if (data.marker) {
                      setWorkoutDetail((cur) =>
                        cur && cur.actId === act.id
                          ? {
                              ...cur,
                              report: {
                                ...cur.report,
                                markers: [...cur.report.markers, data.marker!].sort((a, b) => a.offsetSeconds - b.offsetSeconds),
                              },
                            }
                          : cur,
                      );
                      return data.marker;
                    }
                    return null;
                  }}
                  onDeleteMarker={async (markerId) => {
                    const res = await fetch(
                      `/api/workouts/${encodeURIComponent(activeActivitySourcePair.source)}/${encodeURIComponent(activeActivitySourcePair.sessionId)}/markers?id=${encodeURIComponent(markerId)}`,
                      { method: "DELETE" },
                    );
                    if (!res.ok) return false;
                    setWorkoutDetail((cur) =>
                      cur && cur.actId === act.id
                        ? {
                            ...cur,
                            report: {
                              ...cur.report,
                              markers: cur.report.markers.filter((m) => m.id !== markerId),
                            },
                          }
                        : cur,
                    );
                    return true;
                  }}
                />
                <WorkoutShareSheet
                  open={shareSheetOpen}
                  onOpenChange={setShareSheetOpen}
                  report={loadedDetail.report}
                  shares={loadedDetail.shares}
                  onCreateShare={async ({ permissions, expiry, label }) => {
                    const res = await fetch("/api/workouts/share", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "create",
                        source: activeActivitySourcePair.source,
                        sessionId: activeActivitySourcePair.sessionId,
                        permissions,
                        expiry,
                        label,
                      }),
                    });
                    if (!res.ok) return null;
                    const data = (await res.json()) as { share?: WorkoutShareSummary };
                    if (data.share) {
                      setWorkoutDetail((cur) =>
                        cur && cur.actId === act.id
                          ? { ...cur, shares: [data.share!, ...cur.shares] }
                          : cur,
                      );
                      return data.share;
                    }
                    return null;
                  }}
                  onRevokeShare={async (token) => {
                    const res = await fetch("/api/workouts/share", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "revoke", token }),
                    });
                    if (!res.ok) return false;
                    setWorkoutDetail((cur) =>
                      cur && cur.actId === act.id
                        ? {
                            ...cur,
                            shares: cur.shares.map((sh) =>
                              sh.token === token ? { ...sh, revokedAt: new Date().toISOString(), active: false } : sh,
                            ),
                          }
                        : cur,
                    );
                    return true;
                  }}
                />
              </>
            )}

            {groupedExercises.size > 0 && (
              <section className="card" style={{ display: "grid", gap: ".55rem" }}>
                <h2 style={{ fontSize: "1rem", margin: 0 }}>Hevy Exercises</h2>
                {[...groupedExercises.entries()].map(([exTitle, sets]) => (
                  <div key={exTitle} style={{ borderTop: "1px solid var(--border)", paddingTop: ".45rem" }}>
                    <strong style={{ fontSize: ".88rem" }}>{exTitle}</strong>
                    <div style={{ display: "grid", gap: ".2rem", marginTop: ".25rem", fontSize: ".78rem", color: "var(--muted)" }}>
                      {sets.map((s, i) => (
                        <div key={i} className="split-row">
                          <span>Set {s.setIndex + 1} · {s.setType}</span>
                          <span className="num" style={{ color: "var(--text)" }}>
                            {s.weightKg != null ? `${s.weightKg} kg` : "Load unknown / bodyweight"} × {s.reps ?? "—"}
                            {s.rpe != null ? ` · RPE ${s.rpe}` : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            )}
          </>
        );
      }
    }
  }

  // ===========================================================================
  // MAIN TRAINING OVERVIEW (Sleek, Tappable Bevel Cards → Full-Page Drill-Downs)
  // ===========================================================================
  const cPct = loadPercent(loads?.latestCardio, loads?.cardioStatus, 70);
  const mPct = loadPercent(loads?.latestMuscular, loads?.muscularStatus, 9);
  const cards: Record<string, ReactNode> = {
    strain: showStrainHero && (
      <button type="button" className="card card-interactive training-score-card"
        aria-label="Overall Strain summary" aria-description={strainHasInsight ? "Insight available" : undefined} onClick={() => pushPage({ kind: "strain" })}>
        {strainSummary}
        <span className="training-card-link">Strain breakdown <ChevronRight size={14} /></span>
      </button>
    ),
    recovery: showRecoveryCard && (
      <div className="unlock-gate">
        <button type="button" className={`card card-interactive training-score-card unlock-gate-content ${google && !wearableConnected ? "is-locked" : ""}`}
          aria-label="Recovery Insights" aria-description={recoveryHasInsight ? "Insight available" : undefined} onClick={() => pushPage({ kind: "recovery" })}>
          {recoverySummary}
          <span className="training-card-link">Recovery details <ChevronRight size={14} /></span>
        </button>
        {google && !wearableConnected && (
          <div className="unlock-overlay">
            <h3>Unlock Recovery Insights</h3>
            <p>Connect Google Health or a wearable in Settings to see your sleep, resting HR and HRV.</p>
            {canStartGoogleLink(google) ? (
              <GoogleConnectLink className="unlock-btn" href="/api/integrations/google/connect">Connect Google Health</GoogleConnectLink>
            ) : (
              <button type="button" className="unlock-btn" onClick={onOpenSettings}>
                {google.available ? "Google Health access in Settings" : "Configure in Settings"}
              </button>
            )}
          </div>
        )}
      </div>
    ),
    walking: showWalkingChart && walkingChart,
    cardio: showCardioLoad && (
      <div className="unlock-gate">
        <button
          type="button"
          className={`card card-interactive unlock-gate-content ${Boolean(google) && !wearableConnected ? "is-locked" : ""}`}
          onClick={() => pushPage({ kind: "cardio" })}
          style={{ width: "100%", textAlign: "left" }}
        >
          <div className="split-row">
            <span className="eyebrow metric-tile-label">Cardio Load{aiCardioInsight && <InsightDot />}</span>
            {loads?.cardioStatus ? (
              <span className={`pill ${statusPillClass(loads.cardioStatus.tone)}`}>
                {loads.cardioStatus.label}
              </span>
            ) : (
              <span className="pill teal-soft">%</span>
            )}
          </div>
          <div className="split-row" style={{ marginTop: ".45rem", alignItems: "baseline" }}>
            <strong className="num" style={{ fontSize: "1.55rem", letterSpacing: "-0.03em" }}>
              {loadsBusy && !loads ? "…" : cPct.pct != null ? `${cPct.pct}%` : "—"}
            </strong>
            <span style={{ fontSize: ".74rem", color: "var(--muted)", display: "inline-flex", alignItems: "center", gap: ".2rem" }}>
              {cPct.subtitle} <ChevronRight size={14} />
            </span>
          </div>
        </button>
        {google && !wearableConnected && (
          <div className="unlock-overlay">
            <h3>Unlock Cardio Load</h3>
            <p>Connect Google Health or a wearable in Settings to track heart-rate load.</p>
            {canStartGoogleLink(google) ? (
              <GoogleConnectLink className="unlock-btn" href="/api/integrations/google/connect">
                Connect Google Health
              </GoogleConnectLink>
            ) : (
              <button type="button" className="unlock-btn" onClick={() => onOpenSettings()}>
                {google.available ? "Google Health access in Settings" : "Open Settings"}
              </button>
            )}
          </div>
        )}
      </div>
    ),
    muscular: (!isNoWearable || hasHevyData) && (
      <div className="unlock-gate">
        <button
          type="button"
          className={`card card-interactive unlock-gate-content ${!hasHevyData ? "is-locked" : ""}`}
          onClick={() => pushPage({ kind: "muscular" })}
          style={{ width: "100%", textAlign: "left" }}
        >
          <div className="split-row">
            <span className="eyebrow metric-tile-label">Muscular Load{aiMuscularInsight && <InsightDot />}</span>
            {loads?.muscularStatus ? (
              <span className={`pill ${statusPillClass(loads.muscularStatus.tone)}`}>
                {loads.muscularStatus.label}
              </span>
            ) : (
              <span className="pill protein-soft">%</span>
            )}
          </div>
          <div className="split-row" style={{ marginTop: ".45rem", alignItems: "baseline" }}>
            <strong className="num" style={{ fontSize: "1.55rem", letterSpacing: "-0.03em" }}>
              {loadsBusy && !loads ? "…" : mPct.pct != null ? `${mPct.pct}%` : "—"}
            </strong>
            <span style={{ fontSize: ".74rem", color: "var(--muted)", display: "inline-flex", alignItems: "center", gap: ".2rem" }}>
              {mPct.subtitle} <ChevronRight size={14} />
            </span>
          </div>
        </button>
        {!hasHevyData && (
          <div className="unlock-overlay">
            <h3>Unlock Muscular Load</h3>
            <p>Connect Hevy to track set-level Muscular Load and training status.</p>
            {hevy.oauthAvailable ? (
              <a className="unlock-btn" href="/api/integrations/hevy/connect">
                Connect Hevy to Unlock
              </a>
            ) : (
              <label className="unlock-btn" style={{ cursor: "pointer" }}>
                <Upload size={14} /> Import Hevy CSV / JSON
                <input type="file" accept=".csv,.json,text/csv,application/json" style={{ display: "none" }} onChange={handleFileImport} />
              </label>
            )}
          </div>
        )}
      </div>
    ),
    muscles: (!isNoWearable || hasHevyData) && (
      <div className="unlock-gate">
        <section
          className={`card unlock-gate-content ${!hasHevyData ? "is-locked" : ""}`}
          style={{ display: "grid", gap: ".65rem" }}
          aria-label="Muscle Training Map"
        >
          <div className="split-row">
            <div>
              <span className="eyebrow">Muscle Training Map</span>
              <div style={{ fontSize: ".78rem", color: "var(--muted)", marginTop: ".15rem" }}>
                {loadsBusy && !loads
                  ? "Loading Hevy muscle map…"
                  : loadError ?? muscleSubtitle}
              </div>
            </div>
            <span className="pill">
              Recorded training
            </span>
          </div>

          {loadsBusy && !loads ? (
            <p className="empty" style={{ padding: "1.25rem 0" }}>Loading muscle training history…</p>
          ) : (
            <MuscleFreshnessMap
              entries={loads?.muscleFreshness ?? []}
              compact
              onExpandAll={() => pushPage({ kind: "muscles" })}
            />
          )}
        </section>
        {!hasHevyData && (
          <div className="unlock-overlay">
            <h3>Unlock Muscle Training</h3>
            <p>Connect Hevy to view recorded training by muscle group.</p>
            {hevy.oauthAvailable ? (
              <a className="unlock-btn" href="/api/integrations/hevy/connect">
                Connect Hevy to Unlock
              </a>
            ) : (
              <button type="button" className="unlock-btn" onClick={() => onOpenSettings()}>
                Configure Hevy in Settings
              </button>
            )}
          </div>
        )}
      </div>
    ),
    activities: (
      <section className="card recent-workouts" aria-label="Recent activities">
        <div className="split-row">
          <h2>Activities</h2>
          <button type="button" className="secondary compact" onClick={() => pushPage({ kind: "activities" })}
            aria-label={aiWorkoutInsight ? "Workout trends, insight available" : undefined}>
            <ChartNoAxesColumnIncreasing size={15} /> Workout trends {aiWorkoutInsight && <InsightDot />}
          </button>
        </div>
        <p className="metric-provenance">Last 3 days</p>
        {activitiesError && activityErrorMessage}
        {activitiesBusy && !recentWorkouts.length && <p className="empty" role="status">Loading activities…</p>}
        {recentDays.map(({ day, activities, steps }) => (
          <div key={day} className="recent-workout-day">
            <h3>{day === today ? "Today" : day === addDays(today, -1) ? "Yesterday" : workoutDayLabel(day)}</h3>
            {activities.map((workout) => workoutRow(day, workout))}
            {steps != null && <button type="button" className="compact-row-btn workout-row"
              onClick={() => pushPage({ kind: "activity", id: `walking:${day}`, day })}>
              <div><strong>Daily Walking</strong><div className="meal-meta num">{steps.toLocaleString("en-GB")} steps</div></div>
              <ChevronRight size={16} aria-hidden="true" />
            </button>}
            {!activities.length && steps == null && !activitiesBusy && !activitiesError && <p className="metric-provenance">No activities recorded</p>}
          </div>
        ))}
      </section>
    ),
    patterns: showRecoveryCard && dayPulse && (
      <section className="card" style={{ display: "grid", gap: ".45rem" }} aria-label="Recovery patterns">
        <div className="split-row">
          <span className="eyebrow">Recovery patterns</span>
          <span className="pill">Exploratory</span>
        </div>
        <p className="metric-provenance">Compare your next-day recovery after days with and without each habit. Other factors can affect the result.</p>
        {dayPulse.behaviorImpacts.length === 0 && <p className="metric-provenance">Patterns appear after you have enough days to compare.</p>}
        <div style={{ display: "grid", gap: ".35rem" }}>
          {dayPulse.behaviorImpacts.map((b) => (
            <div key={b.key} className="split-row" style={{ fontSize: ".8rem" }}>
              <span>
                <strong>{b.label}</strong>{" "}
                <span style={{ color: "var(--muted)" }}>({b.withCount}d vs {b.withoutCount}d)</span>
              </span>
              <span className={`pill num ${b.deltaRecovery >= 0 ? "teal-soft" : "danger-soft"}`}>
                {b.deltaRecovery >= 0 ? `+${b.deltaRecovery}` : b.deltaRecovery} pts
              </span>
            </div>
          ))}
        </div>
      </section>
    ),
  };
  const visibleWidgets = widgets.filter(({ id, visible }) => visible && cards[id]);

  if (page?.kind === "widgets") {
    return <WidgetEditor title="Training" catalog={trainingWidgets} initial={widgets} previews={cards}
      defaults={widgetDefaults} onSave={onSaveWidgets} onBack={popPage} />;
  }


  return (
    <DaySwipeContainer day={selectedDay} maxDay={today} onChangeDay={onSelectDay}>
      {/* Clean Header */}
      <div className="page-header" style={{ marginBottom: ".15rem" }}>
        <div className="page-header-title">
          <h1 style={{ fontSize: "1.45rem", letterSpacing: "-0.03em" }}>
            {showRecoveryCard ? "Strain & Recovery" : "Training & Strain"}
          </h1>
          <div className="page-sub">
            <span>{formattedDate}</span>
          </div>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="secondary compact"
            disabled={busy || loading}
            onClick={() => onRecomputeDay(selectedDay)}
            aria-label="Recalculate strain"
          >
            <RefreshCw size={14} />
          </button>
          <button
            type="button"
            className="secondary compact"
            onClick={() => onOpenSettings()}
            aria-label="Walking and strain settings"
          >
            <SlidersHorizontal size={14} />
          </button>
        </div>
      </div>

      {trainingInsight && <AiInsightNote insight={trainingInsight}
        onOpen={() => pushPage({ kind: trainingDestinations[trainingInsight.topic] })} />}

      {/* Compact Date Navigation */}
      <section className="card" style={{ padding: ".6rem .75rem" }} aria-label="Training date navigation">
        <div className="date-nav">
          <button
            type="button"
            className="secondary compact"
            aria-label="Previous training day"
            onClick={() => onSelectDay(addDays(selectedDay, -1))}
          >
            <ChevronLeft size={18} />
          </button>
          <label style={{ flex: 1, minWidth: 0 }}>
            <span className="sr-only">Select training date</span>
            <input
              type="date"
              aria-label="Select training date"
              value={selectedDay}
              max={today}
              onChange={(e) => {
                if (e.target.value) onSelectDay(e.target.value);
              }}
            />
          </label>
          <button
            type="button"
            className="secondary compact"
            aria-label="Next training day"
            disabled={selectedDay >= today}
            onClick={() => onSelectDay(addDays(selectedDay, 1))}
          >
            <ChevronRight size={18} />
          </button>
          {selectedDay !== today && (
            <button type="button" className="secondary compact" onClick={() => onSelectDay(today)}>
              Today
            </button>
          )}
        </div>
      </section>

      {loadError && <p className="metric-provenance" role="alert">{loadError}. Change date or recalculate to retry.</p>}

      {isNoWearable && !phoneStepsEnabled && (
        <section className="card training-score-card" aria-label="Phone steps">
          <strong>Track walking with your phone</strong>
          <button type="button" className="secondary compact" style={{ justifySelf: "start" }}
            onClick={onOpenPhoneSteps}>Set up phone steps</button>
        </section>
      )}

      {visibleWidgets.length ? visibleWidgets.map(({ id }) => (
        <div className="training-widget" key={id}>{cards[id]}</div>
      )) : <p className="empty">Choose what you want to see in Edit widgets.</p>}

      {/* Quiet Hevy Sync Footer */}
      {hevy.connected && (
        <section className="bevel-awaiting-strip" aria-label="Hevy Strength Sync">
          <span>
            <strong>Hevy</strong>
            {hevy.accountLabel ? ` · ${hevy.accountLabel}` : ""} · {hevy.workoutCount} workouts
            {hevy.lastSync ? ` · ${fmtRelativeSync(hevy.lastSync)}` : ""}
          </span>
          <button
            type="button"
            className="secondary compact"
            style={{ minHeight: "30px", padding: ".2rem .6rem", fontSize: ".74rem" }}
            disabled={busy}
            onClick={() => void onSyncHevy()}
          >
            <RefreshCw size={12} /> Sync
          </button>
        </section>
      )}
      <EditWidgetsButton onClick={() => pushPage({ kind: "widgets" })} />
    </DaySwipeContainer>
  );
}
