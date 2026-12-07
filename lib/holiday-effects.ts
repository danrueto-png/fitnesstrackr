import { resolveLocalDayStart } from "./nutrition-model";

export const NEW_YEAR_FIREWORKS_OPENINGS = 3;

export function holidaySchedule(timezone: string) {
  const hatStarts = resolveLocalDayStart("2026-12-01", timezone).getTime();
  const midnight = resolveLocalDayStart("2027-01-01", timezone).getTime();
  const newYearEnd = resolveLocalDayStart("2027-01-02", timezone).getTime();
  return { hatStarts, midnight, newYearEnd };
}

export function shouldPlayNewYearFireworks(now: number, openedAt: number, midnight: number, newYearEnd: number, plays: number) {
  return now >= midnight && now < newYearEnd && openedAt >= midnight && plays < NEW_YEAR_FIREWORKS_OPENINGS;
}
