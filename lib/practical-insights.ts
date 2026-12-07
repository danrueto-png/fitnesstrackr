import type { InsightTone } from "./metric-insights";
import type { DailyNutritionView } from "./nutrition-data";
import { addDays } from "./nutrition-model";
import type { PulseHealthMonitorResult } from "./pulse-engine";

export interface PracticalInsight { title: string; detail: string; tone: InsightTone }

export function sleepFocus(sleepMinutes: number | null, goalMinutes: number): PracticalInsight | null {
  if (sleepMinutes == null) return null;
  const shortfall = goalMinutes - sleepMinutes;
  if (!Number.isFinite(shortfall) || shortfall < 45) return null;
  const short = Math.round(shortfall);
  const shortText = short >= 60 ? `${Math.floor(short / 60)}h${short % 60 ? ` ${short % 60}m` : ""}` : `${short} min`;
  return { title: "Sleep was below your goal", detail: `You logged ${shortText} less than planned. If your schedule allows, give yourself a little more time for sleep tonight.`, tone: "attention" };
}

export function recoveryFocus(monitor?: PulseHealthMonitorResult): PracticalInsight | null {
  const elevatedRhr = monitor?.vitals.some((v) => v.key === "restingHr" && v.status === "high");
  const lowHrv = monitor?.vitals.some((v) => v.key === "hrv" && v.status === "low");
  if (elevatedRhr && lowHrv) {
    return { title: "Two recovery signals shifted", detail: "RHR was higher and HRV lower than your usual ranges. If you also feel run-down, keep the next workout easier and see if the pattern continues.", tone: "attention" };
  }
  if (elevatedRhr || lowHrv) {
    return { title: elevatedRhr ? "RHR was above your usual range" : "HRV was below your usual range", detail: "Check it against how you feel and the next few readings before changing your routine.", tone: "neutral" };
  }
  return null;
}

type MacroKey = "proteinG" | "fibreG" | "carbsG" | "fatG";
type FoodDay = Pick<DailyNutritionView, "day" | "diaryComplete"> & {
  totals: Pick<DailyNutritionView["totals"], "calories"> & Partial<Pick<DailyNutritionView["totals"], MacroKey>>;
  macroTargets: Partial<Pick<DailyNutritionView["macroTargets"], MacroKey>>;
};

export function macroComparison(days: readonly FoodDay[], through: string, key: MacroKey, span = 7) {
  const recentStart = addDays(through, 1 - span);
  const earlierStart = addDays(recentStart, -span);
  const logged = days.filter((day) => day.diaryComplete && day.day >= earlierStart && day.day <= through && day.totals.calories != null &&
    day.totals[key] != null && (day.macroTargets[key] ?? 0) > 0);
  const recent = logged.filter((day) => day.day >= recentStart);
  const earlier = logged.filter((day) => day.day < recentStart);
  if (recent.length < 3) return null;
  const mean = (rows: readonly FoodDay[], get: (day: FoodDay) => number) => rows.reduce((sum, day) => sum + get(day), 0) / rows.length;
  const average = mean(recent, (day) => day.totals[key]!);
  const goal = mean(recent, (day) => day.macroTargets[key]!);
  return { average, goal, count: recent.length, previous: earlier.length >= 3 ? mean(earlier, (day) => day.totals[key]!) : null,
    hit: recent.filter((day) => day.totals[key]! >= day.macroTargets[key]!).length };
}

export function strainFocus(strain: number | null | undefined, guideMax: number | null): PracticalInsight | null {
  return strain != null && guideMax != null && strain > guideMax ? {
    title: "Above your Strain guide", detail: "If you’re feeling tired, give yourself a bit more time to recover before another hard session.", tone: "attention",
  } : null;
}
