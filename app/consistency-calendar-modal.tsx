"use client";

import { calorieGoalMode } from "../lib/calorie-goal";
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Dumbbell, Footprints, X } from "lucide-react";
import { CALORIE_TOLERANCE_KCAL, calorieCalendarStatus, isRunningWorkout, proteinCalendarStatus, stepCalendarStatus, type CalendarStatus } from "../lib/consistency-calendar";
import type { CalendarStrainDay } from "../lib/strain-data";
import type { HistoryDay, NutritionHistory, NutritionSettings } from "./types";

type AdherenceFilter = "all" | "protein" | "calories" | "steps" | "gym" | "running";
const FILTERS: [AdherenceFilter, string][] = [
  ["all", "All"], ["calories", "Calorie Target"], ["protein", "Protein Goal"],
  ["steps", "Steps"], ["gym", "Gym"], ["running", "Running"],
];

interface ConsistencyCalendarModalProps {
  open: boolean;
  today: string;
  settings: NutritionSettings;
  recentHistory: NutritionHistory;
  stepsThreshold?: number;
  onClose: () => void;
  onJumpToDay: (day: string) => void;
  onOpenStepGoalSettings: () => void;
}

function monthBounds(ym: string): { from: string; to: string; label: string; daysInMonth: number; startDow: number } {
  const [y, m] = ym.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const last = new Date(Date.UTC(y, m, 0));
  const daysInMonth = last.getUTCDate();
  const jsDow = first.getUTCDay(); // 0=Sun..6=Sat
  const startDow = (jsDow + 6) % 7; // Mon=0..Sun=6
  const label = first.toLocaleDateString("en-GB", { timeZone: "UTC", month: "long", year: "numeric" });
  return {
    from: `${ym}-01`,
    to: `${ym}-${String(daysInMonth).padStart(2, "0")}`,
    label,
    daysInMonth,
    startDow,
  };
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

async function loadCalendarData<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { cache: "no-store", signal });
  if (!response.ok) throw new Error("Could not load calendar data.");
  return response.json();
}

export function ConsistencyCalendarModal({
  open,
  today,
  settings,
  recentHistory,
  stepsThreshold = 10500,
  onClose,
  onJumpToDay,
  onOpenStepGoalSettings,
}: ConsistencyCalendarModalProps) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [filter, setFilter] = useState<AdherenceFilter>("all");
  const [selectedDay, setSelectedDay] = useState(today);
  const [olderNutrition, setOlderNutrition] = useState<{ key: string; days?: HistoryDay[] }>();
  const [monthStrain, setMonthStrain] = useState<{ key: string; days?: CalendarStrainDay[] }>();
  const [dayStrain, setDayStrain] = useState<{ day: string; totalSteps?: number | null; overallStrain?: number | null }>();

  const bounds = useMemo(() => monthBounds(month), [month]);
  const through = bounds.to < today ? bounds.to : today;
  const rangeKey = `${bounds.from}:${through}`;
  const coversMonth = (recentHistory.days[0]?.day ?? "") <= bounds.from && (recentHistory.days.at(-1)?.day ?? "") >= through;

  useEffect(() => {
    if (!open || coversMonth) return;
    const request = new AbortController();
    void loadCalendarData<NutritionHistory>(`/api/nutrition?from=${bounds.from}&to=${through}`, request.signal)
      .then(({ days }) => {
        if (!request.signal.aborted) setOlderNutrition({ key: rangeKey, days });
      }).catch(() => {
        if (!request.signal.aborted) setOlderNutrition({ key: rangeKey });
      });
    return () => request.abort();
  }, [open, coversMonth, bounds.from, through, rangeKey, recentHistory]);

  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    void loadCalendarData<{ days: CalendarStrainDay[] }>(
      `/api/strain?mode=calendar&from=${bounds.from}&to=${through}`, request.signal,
    ).then(({ days }) => {
      if (!request.signal.aborted) setMonthStrain({ key: rangeKey, days });
    }).catch(() => {
      if (!request.signal.aborted) setMonthStrain({ key: rangeKey });
    });
    return () => request.abort();
  }, [open, bounds.from, through, rangeKey, recentHistory]);

  const nutritionByDay = useMemo(() => {
    const older = olderNutrition?.key === rangeKey ? olderNutrition.days ?? [] : [];
    return new Map([...older, ...recentHistory.days].map((entry) => [entry.day, entry]));
  }, [olderNutrition, rangeKey, recentHistory]);
  const strainByDay = useMemo(() => new Map(
    (monthStrain?.key === rangeKey ? monthStrain.days ?? [] : []).map((entry) => [entry.day, entry]),
  ), [monthStrain, rangeKey]);
  const summary = strainByDay.get(selectedDay);
  const needsDayStrain = open && filter === "all" && summary !== undefined && summary.overallStrain === undefined;

  useEffect(() => {
    if (!needsDayStrain) return;
    const request = new AbortController();
    const timer = window.setTimeout(() => {
      void loadCalendarData<Pick<CalendarStrainDay, "overallStrain" | "totalSteps">>(
        `/api/strain?mode=calendar&day=${selectedDay}`, request.signal,
      ).then((data) => {
        if (!request.signal.aborted) setDayStrain({ day: selectedDay, ...data });
      }).catch(() => undefined);
    }, 150);
    return () => { window.clearTimeout(timer); request.abort(); };
  }, [needsDayStrain, selectedDay, recentHistory]);

  const incomplete = (olderNutrition?.key === rangeKey && !olderNutrition.days && !coversMonth)
    || (monthStrain?.key === rangeKey && !monthStrain.days);

  if (!open) return null;

  const goalMode = calorieGoalMode(settings);
  const isBulkMode = goalMode === "bulk";
  const stepGoal = stepsThreshold.toLocaleString("en-GB");
  const activeCalTarget = nutritionByDay.get(selectedDay)?.target ?? recentHistory.days.at(-1)?.target ?? null;
  const calTargetLabel = activeCalTarget != null ? `${Math.round(activeCalTarget).toLocaleString("en-GB")} kcal` : "calorie target";

  const cells: (string | null)[] = [
    ...Array.from({ length: bounds.startDow }, () => null),
    ...Array.from({ length: bounds.daysInMonth }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`),
  ];

  const legend: Record<AdherenceFilter, Partial<Record<CalendarStatus, string>>> = {
    all: {},
    calories: goalMode === "maintain" ? {
      good: `Within ${CALORIE_TOLERANCE_KCAL} kcal of target`,
      bad: "Outside target range",
      none: "No calories logged",
    } : {
      good: isBulkMode ? `At or above ${calTargetLabel}` : `At or below ${calTargetLabel}`,
      near: `Within ${CALORIE_TOLERANCE_KCAL} kcal of target`,
      bad: isBulkMode ? `Below ${calTargetLabel}` : `Above ${calTargetLabel}`,
      none: "No calories logged",
    },
    protein: { good: "Goal met", near: "Within 10% of goal", bad: "Below goal", none: "No protein data" },
    steps: { good: `${stepGoal}-step goal met`, bad: "Below step goal", none: "No step data" },
    gym: { good: "Gym workout logged", none: "No gym workout logged" },
    running: { good: "Run logged", none: "No run logged" },
  };

  const dayFlags = (day: string) => {
    const n = nutritionByDay.get(day);
    const s = strainByDay.get(day);
    const hasGym = Boolean(s?.activities.some((a) => a.kind === "strength") ||
      n?.workouts?.some((a) => /strength|resistance|weightlifting|weight training/i.test(`${a.exerciseType} ${a.title}`)));
    const hasRunning = Boolean(s?.activities.some((a) => a.kind === "cardio" && isRunningWorkout(a.title)) ||
      n?.workouts?.some((a) => isRunningWorkout(`${a.exerciseType} ${a.title}`)));
    const hasCardio = hasRunning || Boolean(s?.activities.some((a) => a.kind === "cardio"));
    const logged = Boolean(n?.mealCount);
    const steps = n?.energy?.steps ?? s?.totalSteps ?? null;
    const states: Record<Exclude<AdherenceFilter, "all">, CalendarStatus> = {
      calories: calorieCalendarStatus(logged ? n?.totals.calories : null, n?.target, goalMode),
      protein: proteinCalendarStatus(logged ? n?.totals.proteinG : null, n?.macroTargets?.proteinG),
      steps: stepCalendarStatus(steps, stepsThreshold),
      gym: hasGym ? "good" : "none",
      running: hasRunning ? "good" : "none",
    };
    return { states, hasGym, hasCardio };
  };

  const selectedNut = nutritionByDay.get(selectedDay);
  const selectedStrain = summary?.overallStrain === undefined && dayStrain?.day === selectedDay ? dayStrain : summary;
  const selectedSteps = selectedNut?.energy?.steps ?? selectedStrain?.totalSteps ?? null;
  const selectedActivities = summary?.activities.filter((activity) => filter === "all"
    || (filter === "gym" && activity.kind === "strength")
    || (filter === "running" && activity.kind === "cardio" && isRunningWorkout(activity.title))) ?? [];

  function changeMonth(delta: number) {
    const next = shiftMonth(month, delta);
    setMonth(next);
    setSelectedDay(next === today.slice(0, 7) ? today : `${next}-01`);
  }
  const selectedCalDelta =
    selectedNut && selectedNut.mealCount > 0 && selectedNut.totals.calories != null
      ? Math.round(selectedNut.totals.calories - selectedNut.target)
      : null;

  return (
    <dialog className="modal-backdrop" open aria-label="Consistency Calendar" data-dashboard-back="calendar" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-sheet">
        <div className="modal-top">
          <div className="sheet-grabber" />
          <div className="split-row modal-header">
            <h2>Consistency Calendar</h2>
            <button type="button" className="secondary icon-btn modal-close-btn" aria-label="Close calendar" onClick={onClose}>
              <X size={18} />
            </button>
          </div>

          <div className="split-row">
            <button type="button" className="secondary compact home-step-btn" aria-label="Previous month" onClick={() => changeMonth(-1)}>
              <ChevronLeft size={16} />
            </button>
            <strong style={{ fontSize: ".95rem" }}>{bounds.label}</strong>
            <button
              type="button"
              className="secondary compact home-step-btn"
              aria-label="Next month"
              disabled={month >= today.slice(0, 7)}
              onClick={() => changeMonth(1)}
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div className="cal-filter-row" role="group" aria-label="Adherence filter">
            {FILTERS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={filter === key ? "" : "secondary"}
                aria-pressed={filter === key}
                style={{ minHeight: "34px", padding: ".2rem .6rem", fontSize: ".74rem" }}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="modal-body">
          <section className="card" style={{ display: "grid", gap: ".5rem" }}>
            <div className="cal-weekdays">
              {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
                <span key={i}>{d}</span>
              ))}
            </div>
            <div className="cal-grid" aria-busy={monthStrain?.key !== rangeKey || (!coversMonth && olderNutrition?.key !== rangeKey)}>
              {cells.map((day, idx) => {
                if (!day) return <div key={`empty-${idx}`} />;
                const f = dayFlags(day);
                const state = f.states[filter === "all" ? "steps" : filter];
                const available = day <= today;
                const description = !available ? "Future date"
                  : filter === "all" ? "" : legend[filter][state] ?? "";
                const isSelected = day === selectedDay;
                const dayNum = Number(day.slice(8, 10));
                return (
                  <button
                    key={day}
                    type="button"
                    className={`cal-cell ${isSelected ? "is-selected" : ""}`}
                    aria-pressed={isSelected}
                    aria-current={day === today ? "date" : undefined}
                    aria-label={description ? `${day}, ${description}` : day}
                    disabled={!available}
                    onClick={() => setSelectedDay(day)}
                  >
                    <span className={`cal-ring num status-${state}`}>{dayNum}</span>
                    {filter === "all" && <>
                      <span className={`cal-cal-bar status-${f.states.calories}`} aria-hidden="true" />
                      <span className="cal-icons">
                        {f.hasGym && <Dumbbell size={9} aria-label="Gym" />}
                        {f.hasCardio && <Footprints size={9} aria-label="Cardio" />}
                      </span>
                    </>}
                  </button>
                );
              })}
            </div>
            {incomplete && <p className="metric-provenance" role="status">Some calendar data couldn’t load. Open the month again to retry.</p>}
            <div className="cal-legend" aria-label="Calendar key">
              {filter === "all" ? <>
                <div className="cal-legend-group">
                  <span className="cal-legend-title">Steps (circle):</span>
                  {(["good", "bad"] as const).map((status) => (
                    <span className="cal-legend-item" key={status}>
                      <span className={`cal-legend-dot status-${status}`} aria-hidden="true" />{legend.steps[status]}
                    </span>
                  ))}
                </div>
                <div className="cal-legend-group">
                  <span className="cal-legend-title">Calories (bar):</span>
                  {(["good", "near", "bad"] as const).filter((status) => legend.calories[status]).map((status) => (
                    <span className="cal-legend-item" key={status}>
                      <span className={`cal-legend-bar status-${status}`} aria-hidden="true" />{legend.calories[status]}
                    </span>
                  ))}
                </div>
                <div className="cal-legend-group">
                  <span className="cal-legend-title">Workouts:</span>
                  <span className="cal-legend-item"><Dumbbell size={11} aria-hidden="true" /> Gym</span>
                  <span className="cal-legend-item"><Footprints size={11} aria-hidden="true" /> Cardio</span>
                </div>
              </> : Object.entries(legend[filter]).map(([status, label]) => (
                <span className="cal-legend-item" key={status}>
                  <span className={`${filter === "calories" ? "cal-legend-bar" : "cal-legend-dot"} status-${status}`} aria-hidden="true" />{label}
                </span>
              ))}
            </div>
            {filter === "steps" && (
              <button type="button" className="secondary compact" style={{ justifySelf: "start" }} onClick={onOpenStepGoalSettings}>
                Change step goal <ChevronRight size={14} />
              </button>
            )}
          </section>

          <section className="card" style={{ display: "grid", gap: ".55rem" }}>
            <div className="split-row">
              <strong>{selectedDay}</strong>
              <button
                type="button"
                className="secondary compact"
                style={{ minHeight: "32px", fontSize: ".76rem" }}
                onClick={() => {
                  onJumpToDay(selectedDay);
                  onClose();
                }}
              >
                Open in Today <ChevronRight size={14} />
              </button>
            </div>
            {(filter === "all" || filter === "calories" || filter === "protein" || filter === "steps") && (
              <div className="energy-strip cal-detail-strip" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))", marginTop: 0 }}>
                {(filter === "all" || filter === "calories") && (
                  <div className="energy-cell">
                    <span>Calories</span>
                    <strong className="num">
                      {selectedNut?.totals.calories != null
                        ? `${Math.round(selectedNut.totals.calories)} / ${selectedNut.target}${
                            selectedCalDelta != null ? ` (${selectedCalDelta > 0 ? "+" : ""}${selectedCalDelta})` : ""
                          }`
                        : "—"}
                    </strong>
                  </div>
                )}
                {filter === "calories" && selectedNut?.deficit != null && (
                  <div className="energy-cell">
                    <span>{selectedNut.provisional ? "Estimated balance so far" : "Estimated energy balance"}</span>
                    <strong className="num">{Math.abs(Math.round(selectedNut.deficit))} kcal {selectedNut.deficit >= 0 ? "deficit" : "surplus"}</strong>
                  </div>
                )}
                {(filter === "all" || filter === "protein") && (
                  <div className="energy-cell">
                    <span>Protein</span>
                    <strong className="num">
                      {selectedNut?.totals.proteinG != null ? `${Math.round(selectedNut.totals.proteinG)}g` : "—"}
                      {filter === "protein" && selectedNut?.macroTargets?.proteinG != null ? ` / ${selectedNut.macroTargets.proteinG}g` : ""}
                    </strong>
                  </div>
                )}
                {(filter === "all" || filter === "steps") && (
                  <div className="energy-cell">
                    <span>Steps</span>
                    <strong className="num">{selectedSteps != null ? selectedSteps.toLocaleString("en-GB") : "—"}</strong>
                  </div>
                )}
                {filter === "all" && (
                  <div className="energy-cell">
                    <span>Strain</span>
                    <strong className="num">{selectedStrain?.overallStrain != null ? Math.round(selectedStrain.overallStrain) : "—"}</strong>
                  </div>
                )}
              </div>
            )}
            {selectedActivities.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: ".35rem" }}>
                {selectedActivities.map((a) => (
                  <span key={a.id} className="pill accent-soft" style={{ fontSize: ".72rem" }}>{a.title}</span>
                ))}
              </div>
            )}
            {(filter === "gym" || filter === "running") && !selectedActivities.length && (
              <p className="metric-provenance">{legend[filter][dayFlags(selectedDay).states[filter]]}</p>
            )}
          </section>
        </div>
      </div>
    </dialog>
  );
}
