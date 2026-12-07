import { CALORIE_TOLERANCE_KCAL, isCalorieGoalMet, type CalorieGoalMode } from "./calorie-goal";

export { CALORIE_TOLERANCE_KCAL } from "./calorie-goal";
export const STEP_GOAL_TOLERANCE_PERCENT = 3;

export type CalendarStatus = "good" | "near" | "bad" | "none";

export function calorieCalendarStatus(calories: number | null | undefined, target: number | null | undefined, goal: CalorieGoalMode | boolean): CalendarStatus {
  if (calories == null || target == null) return "none";
  const met = isCalorieGoalMet(calories, target, goal);
  if (met == null) return "none";
  if (met) return "good";
  return goal !== "maintain" && Math.abs(calories - target) <= CALORIE_TOLERANCE_KCAL ? "near" : "bad";
}

export function proteinCalendarStatus(protein: number | null | undefined, target: number | null | undefined): CalendarStatus {
  if (protein == null || target == null || target <= 0) return "none";
  return protein >= target ? "good" : protein >= target * 0.9 ? "near" : "bad";
}

export function stepCalendarStatus(steps: number | null | undefined, target: number): CalendarStatus {
  if (steps == null) return "none";
  return steps * 100 >= target * (100 - STEP_GOAL_TOLERANCE_PERCENT) ? "good" : "bad";
}

export function isRunningWorkout(title: string) {
  return /\b(?:run(?:ning|s)?|jog(?:ging|s)?|sprint(?:ing|s)?)\b/i.test(title);
}
