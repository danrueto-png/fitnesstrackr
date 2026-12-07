import { z } from "zod";
import { addDays } from "./nutrition-model";
import type { TrackingMode, WearableProfile } from "./nutrition-model";

export const insightTopics = ["sleep", "recovery", "strain", "workouts", "steps", "cardio", "muscular", "energy", "protein", "fibre", "carbs", "fat", "weight", "waist", "bodyfat", "vo2", "resting-hr", "hrv"] as const;
export const insightRetentionDays = 7;
export type InsightTopic = typeof insightTopics[number];
export type AiInsight = { id: string; day: string; title?: string; detail: string; savedAt: string; read?: boolean; dismissed?: boolean };
export type AiInsights = Partial<Record<InsightTopic, AiInsight>>;
export type MetricInsight = AiInsight & { topic: InsightTopic };
export type AiInsightSettings = { enabled: boolean; active: boolean; insights: AiInsights };
export const defaultInsightSettings: AiInsightSettings = { enabled: false, active: false, insights: {} };
const trendTopics = new Set<InsightTopic>(["workouts", "cardio", "muscular", "energy", "protein", "fibre", "carbs", "fat", "weight", "waist", "bodyfat", "vo2"]);

export const saveAiInsightInput = z.object({
  topic: z.enum(insightTopics),
  title: z.string().trim().min(1).max(70).regex(/^[^\r\n]+$/, "Use a short takeaway as the headline.").optional(),
  detail: z.string().trim().min(1).max(240).regex(/^[^\r\n]+$/, "Write one short paragraph."),
  confirmation: z.literal("SAVE"),
}).strict();

export const insightIdentityInput = z.object({
  topic: z.enum(insightTopics), id: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

type InsightTracking = { trackingMode: TrackingMode; wearableProfile?: WearableProfile; phoneStepsEnabled?: boolean };

export function availableInsightTopics({ trackingMode, wearableProfile = "full", phoneStepsEnabled }: InsightTracking) {
  return insightTopics.filter((topic) => {
    if (topic === "sleep" || topic === "recovery") return trackingMode === "fitbit" && wearableProfile === "full";
    if (topic === "cardio") return wearableProfile !== "none";
    if (topic === "steps") return wearableProfile !== "none" || phoneStepsEnabled === true;
    return true;
  });
}

export function isInsightRead(insight: AiInsight): boolean {
  return insight.read === true || insight.dismissed === true;
}

export function insightForDay(insights: AiInsights, topic: InsightTopic, day: string): MetricInsight | undefined {
  const insight = insights[topic];
  if (!insight || isInsightRead(insight) || insight.day > day) return undefined;
  return day <= (trendTopics.has(topic) ? addDays(insight.day, insightRetentionDays - 1) : insight.day) ? { ...insight, topic } : undefined;
}

export function latestInsightForDay<T extends InsightTopic>(insights: AiInsights, topics: readonly T[], day: string) {
  return topics.flatMap((topic) => {
    const insight = insightForDay(insights, topic, day);
    return insight ? [{ ...insight, topic }] : [];
  }).sort((a, b) => b.savedAt.localeCompare(a.savedAt))[0];
}

export const insightCheckInDays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export type InsightCheckInFrequency = "once" | "daily" | typeof insightCheckInDays[number];

export const insightWritingGuidance = "Write like a thoughtful coach talking directly to the user. Give each card a short headline with the takeaway, then explain what it means in one or two natural sentences. Lead with why the change matters for the user’s goals or routine. Give one useful next move or say what would confirm the trend. Use a number only to support the point. If there is no supported takeaway, skip the card instead of reading the chart back to the user.";

export const reuseInsightScheduleGuidance = "Before setting up recurring FitnessTrackr insights, look for an existing task with the same purpose, even if it has a different name. Update that task in place. Create a task only if there is no matching one. If you can’t check, ask the user to open their task from Scheduled or confirm this is their first insights task.";

export function buildInsightCheckInPrompt(frequency: InsightCheckInFrequency, times: readonly string[], timezone: string) {
  const cadence = frequency === "daily" ? "every day" : `every ${frequency}`;
  const repeat = frequency === "once" ? "" : [
    reuseInsightScheduleGuidance,
    `After the first review, set the FitnessTrackr insights schedule for ${cadence} at ${[...times].sort().join(" and ")} in ${timezone}. Keep an existing task’s identity and replace its old review instructions with the ones above. On future runs, only review and save insights. Handle schedule setup only once.`,
    "Use all the selected times if my plan supports them. If it needs separate tasks or can only run once a day, tell me what you can set up. Confirm the schedule you actually created. If scheduling is unavailable, still do the first review now.",
  ].join(" ");
  return [
    "Find and save new FitnessTrackr insights now in this chat.",
    "Start with get_nutrition_settings and review every available insight topic. Use my local dates and recent recorded data, and use the priorities I’ve chosen to share in this chat. Look across food and energy, workouts and activity, sleep and recovery, and body trends. Use the matching history tools and compare against my goals or usual range when the data supports it.",
    "Use the sources I actually track. If I don’t wear my watch to sleep, skip overnight insights. Use phone steps, meals, body measurements or Hevy where available. Missing readings are unknown. For HRV, look for a pattern across several comparable nights from the same source and use sleep or resting heart rate as context when available. A single HRV reading can’t establish readiness or explain the cause of a change.",
    insightWritingGuidance,
    "Example for HRV: ‘You’re back around your usual range after a dip. See if it holds over the next few nights before changing your training.’ Example for muscular load: ‘Your pressing muscles got more work than usual this week. See how your next press session feels before adding more sets.’ Use a takeaway like these only when the user’s records support it. A single weigh-in does not establish body-fat change, a workout load ratio does not measure recovery, and incomplete meal logs cannot establish a nutrient deficit.",
    "Choose findings with enough evidence to matter. Include multiple areas when they have something useful to say, skip repeats unless the takeaway changed, and leave quiet areas alone. Save one card per worthwhile topic, with no fixed quota. I authorise save_dashboard_insight with confirmation SAVE for these cards. Use a short title and a detail of up to 240 characters. Tell me which cards you actually saved.",
    "Keep insights focused on observations and practical suggestions. Do not diagnose, recommend treatment or change my goals, settings or logs. If FitnessTrackr is unavailable or asks for approval, tell me instead of claiming anything was saved.",
    repeat,
  ].filter(Boolean).join("\n\n");
}
