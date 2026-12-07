import assert from "node:assert/strict";
import { test } from "node:test";
import { formatWorkoutTitle, parseWorkoutSourceBadges } from "../lib/workout-display";
import { formatPortionDetail } from "../app/food-suggestions";

test("formatWorkoutTitle cleans raw provider types while preserving custom names", () => {
  assert.equal(formatWorkoutTitle("running", "running"), "Run");
  assert.equal(formatWorkoutTitle("EXERCISE_TYPE_RUNNING", "EXERCISE_TYPE_RUNNING"), "Run");
  assert.equal(formatWorkoutTitle("traditional_strength_training", "traditional_strength_training"), "Strength training");
  assert.equal(formatWorkoutTitle("outdoor_run", "outdoor_run"), "Running");
  assert.equal(formatWorkoutTitle("running_treadmill", "running_treadmill"), "Treadmill running");
  assert.equal(formatWorkoutTitle("", "cycling"), "Cycling");
  assert.equal(formatWorkoutTitle("Morning 5K Tempo", "running"), "Morning 5K Tempo");
  assert.equal(formatWorkoutTitle("Push Day", "traditional_strength_training"), "Push Day");
});

test("parseWorkoutSourceBadges returns brand keys and accessible labels", () => {
  assert.deepEqual(parseWorkoutSourceBadges("Apple Health", "apple:run-1"), [
    { key: "apple", label: "Apple Health" },
  ]);
  assert.deepEqual(parseWorkoutSourceBadges("Google Health (Strength)", "google:s-1"), [
    { key: "google", label: "Google Health" },
  ]);
  assert.deepEqual(parseWorkoutSourceBadges("Hevy + Apple Health", "hevy:h-1"), [
    { key: "hevy", label: "Hevy" },
    { key: "apple", label: "Apple Health" },
  ]);
  assert.deepEqual(parseWorkoutSourceBadges("Garmin", "garmin:g-1"), [
    { key: "garmin", label: "Garmin" },
  ]);
});

test("formatPortionDetail avoids duplicated counts and keeps gram/ml measures clean", () => {
  assert.equal(formatPortionDetail(1, "item", "1 large egg (~60 g edible, est.)"), "1 large egg (~60 g edible, est.)");
  assert.equal(formatPortionDetail(3, "item", "1 large egg (~60 g edible, est.)"), "3 × large egg (~60 g edible, est.)");
  assert.equal(formatPortionDetail(3, "item", "3 large eggs"), "3 large eggs");
  assert.equal(formatPortionDetail(200, "g", "Grams"), "200 g");
});
