import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyWorkout, formatWorkoutPace, matchesWorkoutFilter, summarizeWorkouts, workoutTrendBuckets, type WorkoutSummary } from "../lib/workout-trends";

const treadmill: WorkoutSummary = {
  id: "test", title: "Treadmill Run", exerciseType: "RUNNING_TREADMILL", kind: "cardio", source: "Google Health",
  startTime: null, durationSeconds: 1200, distanceMeters: 3000, avgHrBpm: null, caloriesKcal: null,
};

test("classifies explicit run settings and keeps generic runs and treadmill walking honest", () => {
  assert.equal(classifyWorkout(treadmill), "treadmill");
  assert.equal(classifyWorkout({ ...treadmill, title: "Run", exerciseType: "OUTDOOR_RUNNING" }), "outdoor-run");
  assert.equal(classifyWorkout({ ...treadmill, title: "Run", exerciseType: "RUNNING" }), "run");
  assert.equal(classifyWorkout({ ...treadmill, title: "Treadmill Walk", exerciseType: "WALKING" }), "walk");
  assert.equal(matchesWorkoutFilter(treadmill, "run"), true);
  assert.equal(matchesWorkoutFilter(treadmill, "outdoor-run"), false);
});

test("weights pace by recorded distance and excludes missing data from workout trend totals", () => {
  const longer = { ...treadmill, durationSeconds: 2100, distanceMeters: 5000 };
  const noDistance = { ...treadmill, durationSeconds: 600, distanceMeters: null };
  const summary = summarizeWorkouts([treadmill, longer, noDistance]);
  assert.equal(summary.seconds, 3900);
  assert.equal(summary.km, 8);
  assert.equal(summary.pace, 412.5);
  assert.equal(summary.longest, longer);
  assert.equal(formatWorkoutPace(412.5), "6:53 /km");
  const buckets = workoutTrendBuckets([{ day: "2026-12-04", activities: [treadmill] }], "2026-11-29", "2026-12-06", "run", false);
  assert.deepEqual(buckets.map(({ day, count, km }) => ({ day, count, km })), [
    { day: "2026-11-23", count: 0, km: null },
    { day: "2026-11-30", count: 1, km: 3 },
  ]);
});
