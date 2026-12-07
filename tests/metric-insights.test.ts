import assert from "node:assert/strict";
import test from "node:test";
import { ageOnDay, bodyFatReference, formatMetricChange, metricHistory, waistHeightReference, wearableMetricInsight } from "../lib/metric-insights";
import { macroComparison, sleepFocus } from "../lib/practical-insights";
import { availableInsightTopics, buildInsightCheckInPrompt, insightForDay, isInsightRead, latestInsightForDay } from "../lib/insight-model";

test("daily insights stay on their date and trend insights remain visible for one week", () => {
  const insight = { id: "first", day: "2026-12-07", savedAt: "2026-12-07T09:00:00.000Z", detail: "Synthetic observation" };
  const insights = { sleep: insight, fibre: insight };
  assert.deepEqual(insightForDay(insights, "sleep", "2026-12-07"), { ...insight, topic: "sleep" });
  assert.equal(insightForDay(insights, "sleep", "2026-12-08"), undefined);
  assert.equal(insightForDay(insights, "fibre", "2026-12-06"), undefined);
  assert.deepEqual(insightForDay(insights, "fibre", "2026-12-13"), { ...insight, topic: "fibre" });
  assert.equal(insightForDay(insights, "fibre", "2026-12-14"), undefined);
  assert.equal(isInsightRead({ ...insight, dismissed: true }), true);
  assert.equal(insightForDay({ sleep: { ...insight, read: true } }, "sleep", insight.day), undefined);
  const next = { ...insight, id: "next", savedAt: "2026-12-07T10:00:00.000Z" };
  assert.equal(latestInsightForDay({ fibre: insight, energy: next }, ["fibre", "energy"], insight.day)?.id, "next");
  assert.equal(latestInsightForDay({ fibre: insight, energy: { ...next, dismissed: true } }, ["fibre", "energy"], insight.day)?.id, "first");
});

test("insight topics respect daytime and phone-only tracking", () => {
  const daytime = availableInsightTopics({ trackingMode: "fitbit", wearableProfile: "daytime" });
  assert.ok(daytime.includes("steps") && daytime.includes("cardio"));
  assert.ok(!daytime.includes("recovery") && !daytime.includes("sleep"));
  const phone = availableInsightTopics({ trackingMode: "manual", wearableProfile: "none", phoneStepsEnabled: true });
  assert.ok(phone.includes("steps") && phone.includes("workouts") && phone.includes("fibre"));
  assert.ok(!phone.includes("sleep") && !phone.includes("cardio"));
  assert.ok(!availableInsightTopics({ trackingMode: "manual", wearableProfile: "none" }).includes("steps"));
});

test("the check-in prompt starts now, covers the whole account and supports more than one time", () => {
  const prompt = buildInsightCheckInPrompt("Friday", ["18:30", "09:00"], "Asia/Kolkata");
  assert.ok(prompt.startsWith("Find and save new FitnessTrackr insights now in this chat."));
  assert.match(prompt, /every available insight topic/);
  assert.match(prompt, /why the change matters/);
  assert.match(prompt, /give one useful next move/i);
  assert.match(prompt, /no fixed quota/);
  assert.match(prompt, /every Friday at 09:00 and 18:30 in Asia\/Kolkata/);
  assert.match(prompt, /Update that task in place\. Create a task only if there is no matching one/);
  assert.match(prompt, /On future runs, only review and save insights/);
  assert.doesNotMatch(buildInsightCheckInPrompt("once", ["09:00"], "Asia/Kolkata"), /set the FitnessTrackr insights schedule/);
});

test("metric comparisons deduplicate dates, match sources and exclude future readings", () => {
  const history = metricHistory([
    { day: "2026-11-01", value: 64, source: "apple" },
    { day: "2026-12-01", value: 61, source: "apple" },
    { day: "2026-12-02", value: 91, source: "google" },
    { day: "2026-12-03", value: 62, source: "apple" },
    { day: "2026-12-04", value: 60, source: "apple" },
    { day: "2026-12-06", value: 64, source: "apple" },
    { day: "2026-12-06", value: 65, source: "apple" },
    { day: "2026-12-08", value: 73, source: "apple" },
  ], "2026-12-06");
  assert.equal(history.latest?.value, 65);
  assert.equal(history.previous?.value, 60);
  assert.equal(history.baseline, 61);
  assert.equal(history.sampleCount, 3);
  assert.equal(wearableMetricInsight("resting-hr", history, 28, "male").status.label, "Building your baseline");
  assert.equal(formatMetricChange(0.004, "ms", 1), "Unchanged");
});

test("age and profile ranges are bounded, with body fat marked by its reference", () => {
  assert.equal(ageOnDay("1998-12-07", "2026-12-06"), 27);
  assert.equal(ageOnDay("1998-12-07", "2026-12-07"), 28);
  assert.equal(bodyFatReference(17, "male"), null);
  assert.equal(bodyFatReference(40, "female")?.low, 23);
  const fat = metricHistory([{ day: "2026-12-06", value: 22.6 }], "2026-12-06");
  assert.equal(wearableMetricInsight("bodyfat", fat, 28, "male").status.label, "Above reference");
  assert.equal(wearableMetricInsight("bodyfat", fat, 28, "female").status.label, "Within reference");
  assert.equal(wearableMetricInsight("bodyfat", fat, null, null).reference, null);
  assert.equal(waistHeightReference(90, 175, 72, 28)?.tone, "attention");
  assert.equal(waistHeightReference(90, 175, 110, 28), null);
});

test("nutrition recommendations use only ended logged days and compare with each dated target", () => {
  const days = [4, 5, 6, 7].map((day) => ({ day: `2026-12-0${day}`, diaryComplete: day < 7,
    totals: { calories: 1900, proteinG: 100, fibreG: 20 }, macroTargets: { proteinG: day === 4 ? 90 : 110, fibreG: 25 } }));
  const comparison = macroComparison(days, "2026-12-07", "proteinG");
  assert.equal(comparison?.count, 3);
  assert.equal(comparison?.hit, 1);
  assert.equal(comparison?.previous, null);
  assert.equal(macroComparison(days.slice(2), "2026-12-07", "proteinG"), null);
  assert.equal(sleepFocus(435, 480)?.tone, "attention");
  assert.equal(sleepFocus(null, 480), null);
});
