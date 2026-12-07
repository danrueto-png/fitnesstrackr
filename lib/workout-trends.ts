import { addDays } from "./nutrition-model";
import { workoutCategory } from "./source-priority";

export interface WorkoutSummary {
  id: string;
  title: string;
  displayTitle?: string | null;
  kind: "strength" | "cardio";
  exerciseType: string;
  source: string;
  startTime: string | null;
  durationSeconds: number | null;
  distanceMeters: number | null;
  avgHrBpm: number | null;
  caloriesKcal: number | null;
}

export const workoutFilters = [
  ["all", "All workouts"], ["run", "Running"], ["outdoor-run", "Outdoor run"],
  ["treadmill", "Treadmill"], ["strength", "Strength"], ["cycle", "Cycling"],
  ["walk", "Walking & hiking"], ["swim", "Swimming"], ["row", "Rowing"],
  ["other", "Other workouts"],
] as const;

export type WorkoutFilter = typeof workoutFilters[number][0];
type WorkoutClassification = Exclude<WorkoutFilter, "all">;

export interface WorkoutDay {
  day: string;
  activities: WorkoutSummary[];
}

export function classifyWorkout(workout: Pick<WorkoutSummary, "title" | "kind"> & { exerciseType?: string }): WorkoutClassification {
  if (workout.kind === "strength") return "strength";
  const description = `${workout.exerciseType ?? ""} ${workout.title}`.toLowerCase().replace(/[_-]/g, " ");
  const category = workoutCategory(workout);
  if (category === "run" || /\btreadmill\b/.test(description) && category !== "walk") {
    if (/\b(treadmill|indoor)\b/.test(description)) return "treadmill";
    if (/\boutdoors?\b/.test(description)) return "outdoor-run";
    return "run";
  }
  if (category === "walk" || category === "cycle" || category === "swim" || category === "row") return category;
  return "other";
}

export function matchesWorkoutFilter(workout: WorkoutSummary, filter: WorkoutFilter) {
  const type = classifyWorkout(workout);
  return filter === "all" || type === filter || (filter === "run" && (type === "outdoor-run" || type === "treadmill"));
}

export function formatWorkoutPace(secondsPerKm: number) {
  const seconds = Math.round(secondsPerKm);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} /km`;
}

export function workoutPace(workout: Pick<WorkoutSummary, "durationSeconds" | "distanceMeters">) {
  const { durationSeconds, distanceMeters } = workout;
  return durationSeconds && distanceMeters && durationSeconds > 0 && distanceMeters > 0
    ? durationSeconds * 1000 / distanceMeters
    : null;
}

export function summarizeWorkouts(workouts: WorkoutSummary[]) {
  let seconds: number | null = null;
  let meters: number | null = null;
  let longest: WorkoutSummary | null = null;
  let pacedSeconds = 0;
  let pacedMeters = 0;
  for (const workout of workouts) {
    if (workout.durationSeconds != null) seconds = (seconds ?? 0) + workout.durationSeconds;
    if (workout.distanceMeters != null && workout.distanceMeters > 0) {
      meters = (meters ?? 0) + workout.distanceMeters;
      if (workout.distanceMeters > (longest?.distanceMeters ?? 0)) longest = workout;
      if (workout.durationSeconds != null && workout.durationSeconds > 0) {
        pacedSeconds += workout.durationSeconds;
        pacedMeters += workout.distanceMeters;
      }
    }
  }
  return { count: workouts.length, seconds, km: meters == null ? null : meters / 1000, pace: pacedMeters ? pacedSeconds * 1000 / pacedMeters : null, longest };
}

export function workoutTrendBuckets(days: WorkoutDay[], from: string, to: string, filter: WorkoutFilter, daily: boolean) {
  const buckets = new Map<string, WorkoutSummary[]>();
  const bucketStart = (day: string) => daily ? day : addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));
  for (let day = bucketStart(from); day <= to; day = addDays(day, daily ? 1 : 7)) buckets.set(day, []);
  for (const day of days) {
    if (day.day < from || day.day > to) continue;
    const bucket = buckets.get(bucketStart(day.day));
    if (bucket) bucket.push(...day.activities.filter((workout) => matchesWorkoutFilter(workout, filter)));
  }
  return Array.from(buckets, ([day, workouts]) => ({ day, ...summarizeWorkouts(workouts) }));
}
