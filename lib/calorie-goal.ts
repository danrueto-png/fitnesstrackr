export const CALORIE_GOAL_MODES = ["cut", "maintain", "bulk"] as const;
export type CalorieGoalMode = (typeof CALORIE_GOAL_MODES)[number];

export const CALORIE_GOAL_LABELS = {
  cut: "Cut",
  maintain: "Maintenance",
  bulk: "Lean bulk",
} satisfies Record<CalorieGoalMode, string>;

export const CALORIE_TOLERANCE_KCAL = 50;

export function calorieGoalMode(settings: { goalMode?: CalorieGoalMode | null; bulkMode?: boolean | null }): CalorieGoalMode {
  return settings.goalMode ?? (settings.bulkMode ? "bulk" : "cut");
}

export function isCalorieGoalMet(
  intake: number | null | undefined,
  target: number,
  goal: CalorieGoalMode | boolean = "cut",
): boolean | null {
  if (intake == null || !Number.isFinite(intake) || !Number.isFinite(target) || target <= 0) return null;
  if (goal === "maintain") return Math.abs(intake - target) <= CALORIE_TOLERANCE_KCAL;
  return goal === "bulk" || goal === true ? intake >= target : intake <= target;
}
