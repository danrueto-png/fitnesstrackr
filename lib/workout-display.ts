export type WorkoutSourceKey =
  | "apple"
  | "hevy"
  | "google"
  | "garmin"
  | "health_connect"
  | "other";

export interface WorkoutSourceBadgeInfo {
  key: WorkoutSourceKey;
  label: string;
}

const RAW_TYPE_DISPLAY_MAP: Record<string, string> = {
  running: "Run",
  outdoor_run: "Running",
  outdoor_running: "Running",
  run: "Run",
  treadmill: "Treadmill running",
  indoor_running: "Treadmill running",
  running_treadmill: "Treadmill running",
  treadmill_running: "Treadmill running",
  traditional_strength_training: "Strength training",
  strength_training: "Strength training",
  functional_strength_training: "Strength training",
  weight_training: "Strength training",
  weightlifting: "Strength training",
  strength: "Strength training",
  walking: "Walking",
  outdoor_walk: "Walking",
  indoor_walk: "Walking",
  walk: "Walking",
  cycling: "Cycling",
  biking: "Cycling",
  outdoor_cycling: "Cycling",
  bike: "Cycling",
  cycle: "Cycling",
  indoor_cycling: "Indoor cycling",
  spinning: "Indoor cycling",
  stationary_bike: "Indoor cycling",
  swimming: "Swimming",
  pool_swimming: "Swimming",
  open_water_swimming: "Swimming",
  swim: "Swimming",
  rowing: "Rowing",
  rowing_machine: "Rowing",
  row: "Rowing",
  hiit: "HIIT",
  high_intensity_interval_training: "HIIT",
  hiking: "Hiking",
  hike: "Hiking",
  yoga: "Yoga",
  elliptical: "Elliptical",
  core_training: "Core training",
  core: "Core training",
  pilates: "Pilates",
  stair_climbing: "Stair climbing",
  stair_stepper: "Stair climbing",
  mixed_cardio: "Cardio",
  cardio: "Cardio",
};

function normalizeTypeToken(value: string): string {
  return value
    .trim()
    .replace(/^EXERCISE_TYPE_/i, "")
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function isRawIdentifierTitle(rawTitle: string, exerciseType?: string | null): boolean {
  const trimmed = rawTitle.trim();
  if (!trimmed) return true;
  if (/^EXERCISE_TYPE_/i.test(trimmed)) return true;
  if (trimmed.includes("_")) return true;
  const normTitle = normalizeTypeToken(trimmed);
  if (RAW_TYPE_DISPLAY_MAP[normTitle]) return true;
  if (exerciseType && normalizeTypeToken(exerciseType) === normTitle) return true;
  return false;
}

export function workoutDisplayTitle(notes: unknown): string | null {
  if (!notes || typeof notes !== "object" || !("displayTitle" in notes)) return null;
  return typeof notes.displayTitle === "string" ? notes.displayTitle : null;
}

/**
 * Formats a workout title cleanly: maps raw provider exercise type tokens
 * ("running", "traditional_strength_training", "EXERCISE_TYPE_RUNNING") into
 * readable titles ("Run", "Strength training") while preserving custom names.
 */
export function formatWorkoutTitle(
  title: string | null | undefined,
  exerciseType?: string | null,
  displayTitle?: string | null,
): string {
  if (displayTitle) return displayTitle;
  const trimmedTitle = typeof title === "string" ? title.trim() : "";
  const trimmedType = typeof exerciseType === "string" ? exerciseType.trim() : "";

  if (!trimmedTitle) {
    const typeToken = normalizeTypeToken(trimmedType);
    if (typeToken && RAW_TYPE_DISPLAY_MAP[typeToken]) return RAW_TYPE_DISPLAY_MAP[typeToken];
    if (typeToken) {
      const words = typeToken.replace(/_/g, " ");
      return words.charAt(0).toUpperCase() + words.slice(1);
    }
    return "Workout";
  }

  if (isRawIdentifierTitle(trimmedTitle, trimmedType)) {
    const titleToken = normalizeTypeToken(trimmedTitle);
    if (RAW_TYPE_DISPLAY_MAP[titleToken]) return RAW_TYPE_DISPLAY_MAP[titleToken];
    const typeToken = normalizeTypeToken(trimmedType);
    if (typeToken && RAW_TYPE_DISPLAY_MAP[typeToken]) return RAW_TYPE_DISPLAY_MAP[typeToken];
    const fallback = titleToken.replace(/_/g, " ");
    return fallback ? fallback.charAt(0).toUpperCase() + fallback.slice(1) : "Workout";
  }

  return trimmedTitle;
}

function mapSourcePart(raw: string): WorkoutSourceBadgeInfo {
  const clean = raw
    .replace(/\s*\(Strength\)\s*$/i, "")
    .trim();
  const lower = clean.toLowerCase();

  if (lower === "hevy" || lower.includes("hevy")) {
    return { key: "hevy", label: "Hevy" };
  }
  if (lower === "apple" || lower.includes("apple health") || lower.includes("healthkit")) {
    return { key: "apple", label: "Apple Health" };
  }
  if (lower === "google" || lower.includes("google health") || lower.includes("google fit") || lower.includes("fitbit")) {
    return { key: "google", label: "Google Health" };
  }
  if (lower === "health_connect" || lower.includes("health connect")) {
    return { key: "health_connect", label: "Health Connect" };
  }
  if (lower.includes("garmin")) {
    return { key: "garmin", label: "Garmin" };
  }
  return { key: "other", label: clean || "Workout" };
}

/**
 * Extracts structured source badges with brand icon keys & accessible labels
 * from formatted source labels ("Hevy + Apple Health", "Google Health (Strength)")
 * or raw IDs ("apple:...", "hevy:...", "google:...").
 */
export function parseWorkoutSourceBadges(source: string, id?: string): WorkoutSourceBadgeInfo[] {
  const parts = source
    .split(/\s*\+\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const badges: WorkoutSourceBadgeInfo[] = [];

  for (const part of parts) {
    const info = mapSourcePart(part);
    const dedupKey = `${info.key}:${info.label.toLowerCase()}`;
    if (!seen.has(dedupKey)) {
      seen.add(dedupKey);
      badges.push(info);
    }
  }

  if (badges.length === 0 && id) {
    const prefix = id.split(":")[0]?.trim();
    if (prefix && prefix !== "walking") {
      badges.push(mapSourcePart(prefix));
    }
  }

  return badges.length > 0 ? badges : [{ key: "other", label: "Workout" }];
}
