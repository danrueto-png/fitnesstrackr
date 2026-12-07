import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, gte, lte, sql } from "drizzle-orm";
import { z } from "zod";
import type { AuthDatabase } from "./auth";
import { fetchGoogleWorkoutTelemetry } from "./google-health";
import { NutritionError } from "./nutrition-data";
import {
  dailyRecovery,
  dailySleep,
  dailyWorkout,
  heartRateSample,
  measurement,
  nutritionPreference,
  trainingPreference,
  workoutMarker,
  workoutShare,
} from "./schema";
import { formatSourceLabel, selectHrSamplesForWindow } from "./source-priority";
import { formatWorkoutTitle, workoutDisplayTitle } from "./workout-display";
import { computeEdwardsTrimp, DEFAULT_STRAIN_SETTINGS } from "./strain-engine";
import {
  classifyWorkoutSport,
  DEFAULT_SHARE_PERMISSIONS,
  deriveKmSplitsFromSamples,
  derivePausedAndMovingTime,
  redactReportForPermissions,
  type WorkoutAthleteNotes,
  type WorkoutEventItem,
  type WorkoutMarkerCategory,
  type WorkoutMarkerItem,
  type WorkoutReportPayload,
  type WorkoutSamplePoint,
  type WorkoutSharePermissions,
  type WorkoutSplitItem,
  type WorkoutTelemetryCache,
} from "./workout-export";

export const sharePermissionsSchema = z.object({
  stats: z.boolean().default(true),
  heartRate: z.boolean().default(true),
  cadence: z.boolean().default(true),
  splits: z.boolean().default(true),
  notes: z.boolean().default(false),
  markers: z.boolean().default(false),
  discomfort: z.boolean().default(false),
  body: z.boolean().default(false),
  recovery: z.boolean().default(false),
});

export const athleteNotesInputSchema = z.object({
  rpe: z.number().int().min(1).max(10).nullable().optional(),
  fatigue: z.number().int().min(1).max(10).nullable().optional(),
  terrain: z.string().trim().max(120).optional().default(""),
  weather: z.string().trim().max(120).optional().default(""),
  notes: z.string().trim().max(2000).optional().default(""),
});

export const workoutMarkerInputSchema = z.object({
  offsetSeconds: z.number().int().min(0).max(604800),
  distanceMeters: z.number().finite().min(0).max(500000).nullable().optional(),
  category: z.enum([
    "knee_discomfort",
    "started_walking",
    "increased_pace",
    "uphill",
    "fatigue",
    "break_stop",
    "custom",
  ]),
  note: z.string().trim().max(500).optional().default(""),
  discomfortSeverity: z.number().int().min(0).max(10).nullable().optional(),
});

export const workoutShareCreateSchema = z.object({
  source: z.string().trim().min(1).max(60),
  sessionId: z.string().trim().min(1).max(200),
  label: z.string().trim().max(120).optional().default(""),
  permissions: sharePermissionsSchema.default(DEFAULT_SHARE_PERMISSIONS),
  expiry: z.enum(["7d", "30d", "never"]).default("30d"),
});

export interface WorkoutShareSummary {
  token: string;
  source: string;
  sessionId: string;
  label: string;
  permissions: WorkoutSharePermissions;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  active: boolean;
}

function normalizeAthleteNotes(raw: unknown): WorkoutAthleteNotes | null {
  if (!raw || typeof raw !== "object") return null;
  const parsed = athleteNotesInputSchema.safeParse(raw);
  if (!parsed.success) return null;
  const d = parsed.data;
  if (d.rpe == null && d.fatigue == null && !d.terrain && !d.weather && !d.notes) return null;
  return {
    rpe: d.rpe ?? null,
    fatigue: d.fatigue ?? null,
    terrain: d.terrain,
    weather: d.weather,
    notes: d.notes,
  };
}

function buildMergedSamples(params: {
  startMs: number | null;
  hrSamples: { recordedAt: string; bpm: number }[];
  telemetry: WorkoutTelemetryCache | null;
  distanceMeters: number | null;
  movingTimeSeconds: number | null;
}): {
  samples: WorkoutSamplePoint[];
  aggregation: WorkoutReportPayload["dataQuality"]["aggregation"];
} {
  const { startMs, hrSamples, telemetry } = params;
  const telSamples = telemetry?.samples ?? [];
  const telAggregation = telemetry?.aggregation ?? {
    method: "raw" as const,
    intervalSeconds: null,
    rawCount: hrSamples.length,
    returnedCount: 0,
  };

  if (telSamples.length === 0 && hrSamples.length === 0) {
    return {
      samples: [],
      aggregation: { method: "raw", intervalSeconds: null, rawCount: 0, returnedCount: 0 },
    };
  }

  const bucketMap = new Map<number, WorkoutSamplePoint>();
  const baseMs =
    startMs ??
    (telSamples[0] ? Date.parse(telSamples[0].t) : hrSamples[0] ? Date.parse(hrSamples[0].recordedAt) : 0);

  // Determine resolution: if telemetry exists, align HR samples onto telemetry buckets or second resolution
  const stepSec = Math.max(5, telAggregation.intervalSeconds ?? (hrSamples.length > 360 ? Math.ceil(hrSamples.length / 300) * 5 : 5));
  const alignMs = (tsMs: number) => Math.round((tsMs - baseMs) / (stepSec * 1000)) * stepSec;

  for (const ts of telSamples) {
    const ms = Date.parse(ts.t);
    if (!Number.isFinite(ms)) continue;
    const offset = Math.max(0, Math.round((ms - baseMs) / 1000));
    const speed = ts.speedMps ?? null;
    const pace = speed != null && speed > 0.05 ? Math.round((1000 / speed) * 10) / 10 : null;
    bucketMap.set(offset, {
      offsetSeconds: offset,
      recordedAt: ts.t,
      distanceMeters: ts.distanceMeters ?? null,
      hrBpm: null,
      speedMps: speed,
      paceSecPerKm: pace,
      cadenceSpm: ts.cadenceSpm ?? null,
      strideLengthM: ts.strideLengthM ?? null,
      verticalOscillationMm: ts.verticalOscillationMm ?? null,
    });
  }

  // Fill HR into nearest point or create HR-only timeline points
  const telOffsets = [...bucketMap.keys()].sort((a, b) => a - b);
  const hrAccum = new Map<number, { sum: number; count: number; iso: string }>();

  for (const hr of hrSamples) {
    const ms = Date.parse(hr.recordedAt);
    if (!Number.isFinite(ms)) continue;
    const offset = Math.max(0, Math.round((ms - baseMs) / 1000));
    if (telOffsets.length > 0) {
      // snap to nearest telemetry point within 30s
      let bestOffset = offset;
      let bestDiff = 31;
      for (const candidate of telOffsets) {
        const diff = Math.abs(candidate - offset);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestOffset = candidate;
        }
      }
      const key = bestDiff <= 30 ? bestOffset : alignMs(ms);
      const prev = hrAccum.get(key);
      if (prev) {
        prev.sum += hr.bpm;
        prev.count += 1;
      } else {
        hrAccum.set(key, { sum: hr.bpm, count: 1, iso: hr.recordedAt });
      }
    } else {
      const key = hrSamples.length > 360 ? alignMs(ms) : offset;
      const prev = hrAccum.get(key);
      if (prev) {
        prev.sum += hr.bpm;
        prev.count += 1;
      } else {
        hrAccum.set(key, { sum: hr.bpm, count: 1, iso: hr.recordedAt });
      }
    }
  }

  for (const [offset, acc] of hrAccum.entries()) {
    const avgHr = Math.round((acc.sum / acc.count) * 10) / 10;
    const existing = bucketMap.get(offset);
    if (existing) {
      existing.hrBpm = avgHr;
    } else {
      bucketMap.set(offset, {
        offsetSeconds: Math.max(0, offset),
        recordedAt: acc.iso,
        distanceMeters: null,
        hrBpm: avgHr,
        speedMps: null,
        paceSecPerKm: null,
        cadenceSpm: null,
        strideLengthM: null,
        verticalOscillationMm: null,
      });
    }
  }

  const samples = [...bucketMap.values()].sort((a, b) => a.offsetSeconds - b.offsetSeconds);

  // Backfill linear distance estimate ONLY along points that also lack distance telemetry if total distance is known and stream has speed?
  // Do NOT fabricate GPS/distance trajectories when neither distance telemetry nor speed exists.
  const bucketed = telAggregation.method === "bucket_mean" || (hrSamples.length > 360 && telSamples.length === 0);

  return {
    samples,
    aggregation: {
      method: bucketed ? "bucket_mean" : "raw",
      intervalSeconds: bucketed ? (telAggregation.intervalSeconds ?? stepSec) : null,
      rawCount: Math.max(telAggregation.rawCount, hrSamples.length),
      returnedCount: samples.length,
    },
  };
}

async function assembleWorkoutReport(
  db: AuthDatabase,
  userId: string,
  row: typeof dailyWorkout.$inferSelect,
  options: {
    includeHr?: boolean;
    includeMarkers?: boolean;
    includeBody?: boolean;
    includeRecovery?: boolean;
    refreshTelemetry?: boolean;
  } = {},
): Promise<WorkoutReportPayload> {
  const {
    includeHr = true,
    includeMarkers = true,
    includeBody = true,
    includeRecovery = true,
    refreshTelemetry = false,
  } = options;

  let telemetry = (row.telemetryJson as WorkoutTelemetryCache | null) ?? null;
  let telemetrySyncedAt = row.telemetrySyncedAt;
  const sportKind = classifyWorkoutSport(row.exerciseType, row.title);

  // Lazy-fetch intraday speed/cadence/stride/vertical streams only on owner open when never fetched or explicitly requested
  if (
    row.source === "google" &&
    sportKind !== "strength" &&
    row.startTime &&
    (refreshTelemetry || !row.telemetrySyncedAt)
  ) {
    try {
      const fetched = await fetchGoogleWorkoutTelemetry(db, userId, {
        sessionId: row.sessionId,
        startTime: row.startTime,
        endTime: row.endTime,
        durationSeconds: row.durationSeconds,
      });
      if (fetched) {
        telemetry = fetched;
        telemetrySyncedAt = new Date();
      }
    } catch {
      // Graceful fallback: missing/denied v4beta streams never break workout viewing
    }
  }

  const [prefRows, trainRows, hrRows, markerRows, weightRows, recoveryRows, sleepRows] = await Promise.all([
    db.select().from(nutritionPreference).where(eq(nutritionPreference.userId, userId)).limit(1),
    includeHr
      ? db.select().from(trainingPreference).where(eq(trainingPreference.userId, userId)).limit(1)
      : Promise.resolve([]),
    includeHr && row.startTime
      ? db
          .select()
          .from(heartRateSample)
          .where(
            and(
              eq(heartRateSample.userId, userId),
              gte(heartRateSample.recordedAt, new Date(row.startTime.getTime() - 60_000)),
              lte(
                heartRateSample.recordedAt,
                new Date((row.endTime?.getTime() ?? row.startTime.getTime() + (row.durationSeconds ?? 3600) * 1000) + 60_000),
              ),
            ),
          )
          .orderBy(asc(heartRateSample.recordedAt))
      : Promise.resolve([]),
    includeMarkers
      ? db
          .select()
          .from(workoutMarker)
          .where(
            and(
              eq(workoutMarker.userId, userId),
              eq(workoutMarker.source, row.source),
              eq(workoutMarker.sessionId, row.sessionId),
            ),
          )
          .orderBy(asc(workoutMarker.offsetSeconds), asc(workoutMarker.createdAt))
      : Promise.resolve([]),
    includeBody
      ? db
          .select({ date: measurement.date, value: measurement.value })
          .from(measurement)
          .where(
            and(
              eq(measurement.userId, userId),
              eq(measurement.metric, "weight"),
              eq(measurement.side, "none"),
              lte(measurement.date, row.day),
            ),
          )
          .orderBy(desc(measurement.date))
          .limit(1)
      : Promise.resolve([]),
    includeRecovery
      ? db
          .select()
          .from(dailyRecovery)
          .where(and(eq(dailyRecovery.userId, userId), eq(dailyRecovery.day, row.day)))
          .limit(1)
      : Promise.resolve([]),
    includeRecovery
      ? db
          .select()
          .from(dailySleep)
          .where(and(eq(dailySleep.userId, userId), eq(dailySleep.day, row.day)))
          .limit(1)
      : Promise.resolve([]),
  ]);

  const startMs = row.startTime?.getTime() ?? null;
  const endMs =
    row.endTime?.getTime() ??
    (startMs != null && row.durationSeconds != null ? startMs + row.durationSeconds * 1000 : null);

  const matchedHr =
    includeHr && startMs != null && endMs != null
      ? selectHrSamplesForWindow(
          hrRows,
          startMs,
          endMs,
          row.source || prefRows[0]?.primaryWorkoutSource || undefined,
        ).map((s) => ({ recordedAt: s.recordedAt.toISOString(), bpm: s.bpm }))
      : [];

  const maxHrConfigured = trainRows[0]?.maxHrBpm ?? DEFAULT_STRAIN_SETTINGS.maxHrBpm;
  const maxHrIsEstimated = trainRows[0]?.maxHrIsEstimated ?? DEFAULT_STRAIN_SETTINGS.maxHrIsEstimated;
  const trimp = includeHr
    ? computeEdwardsTrimp(matchedHr, maxHrConfigured, {
        fallbackActiveZoneMinutes: row.activeZoneMinutes,
        maxHrIsEstimated,
      })
    : null;

  const hrZonesTotal = trimp ? trimp.zones.reduce((sum, z) => sum + z.minutes, 0) : 0;
  const hrZones = trimp && hrZonesTotal > 0
    ? trimp.zones.map((z) => ({
        zone: z.zone,
        label: z.label,
        minBpm: z.minBpm,
        maxBpm: z.maxBpm,
        minutes: Math.round(z.minutes * 10) / 10,
        pct: Math.round((z.minutes / hrZonesTotal) * 100),
      }))
    : [];

  const events = Array.isArray(row.eventsJson) ? (row.eventsJson as WorkoutEventItem[]) : [];
  const timing = derivePausedAndMovingTime({
    startTime: row.startTime?.toISOString() ?? null,
    endTime: row.endTime?.toISOString() ?? null,
    durationSeconds: row.durationSeconds,
    activeDurationSeconds: row.activeDurationSeconds,
    events,
  });

  const merged = buildMergedSamples({
    startMs,
    hrSamples: matchedHr,
    telemetry,
    distanceMeters: row.distanceMeters,
    movingTimeSeconds: timing.movingTimeSeconds,
  });

  const providerSplits = Array.isArray(row.splitsJson) ? (row.splitsJson as WorkoutSplitItem[]) : [];
  const splits =
    providerSplits.length > 0
      ? providerSplits.map((sp, i) => ({ ...sp, index: sp.index || i + 1, provenance: sp.provenance ?? "measured" as const }))
      : deriveKmSplitsFromSamples(merged.samples, row.distanceMeters);

  const observedMaxHr =
    matchedHr.length > 0 ? Math.max(...matchedHr.map((h) => h.bpm)) : null;
  const maxHrBpm = row.maxHrBpm ?? observedMaxHr;
  const avgHrBpm =
    row.avgHrBpm ??
    (matchedHr.length > 0
      ? Math.round((matchedHr.reduce((a, b) => a + b.bpm, 0) / matchedHr.length) * 10) / 10
      : null);

  const avgSpeedMps =
    row.avgSpeedMps ??
    (row.distanceMeters && timing.movingTimeSeconds && timing.movingTimeSeconds > 0
      ? Math.round((row.distanceMeters / timing.movingTimeSeconds) * 1000) / 1000
      : null);
  const avgPaceSecPerKm =
    row.avgPaceSecPerKm ??
    (avgSpeedMps && avgSpeedMps > 0.05 ? Math.round((1000 / avgSpeedMps) * 10) / 10 : null);

  const cadencePts = merged.samples.map((s) => s.cadenceSpm).filter((v): v is number => v != null && v > 0);
  const avgCadenceSpm =
    row.avgCadenceSpm ??
    (cadencePts.length > 0
      ? Math.round((cadencePts.reduce((a, b) => a + b, 0) / cadencePts.length) * 10) / 10
      : null);

  const measuredFields: string[] = [];
  const derivedFields: string[] = [];
  const unavailableFields: string[] = [];

  if (row.distanceMeters != null) measuredFields.push("distanceMeters"); else unavailableFields.push("distanceMeters");
  if (row.activeDurationSeconds != null) measuredFields.push("movingTimeSeconds"); else if (timing.movingTimeSeconds != null) derivedFields.push("movingTimeSeconds"); else unavailableFields.push("movingTimeSeconds");
  if (timing.pausedTimeSeconds != null) derivedFields.push("pausedTimeSeconds");
  if (row.avgSpeedMps != null) measuredFields.push("avgSpeedMps"); else if (avgSpeedMps != null) derivedFields.push("avgSpeedMps");
  if (row.avgPaceSecPerKm != null) measuredFields.push("avgPaceSecPerKm"); else if (avgPaceSecPerKm != null) derivedFields.push("avgPaceSecPerKm");
  if (avgHrBpm != null) measuredFields.push("avgHrBpm"); else unavailableFields.push("avgHrBpm");
  if (maxHrBpm != null) measuredFields.push("maxHrBpm"); else unavailableFields.push("maxHrBpm");
  if (row.elevationGainMeters != null) measuredFields.push("elevationGainMeters"); else unavailableFields.push("elevationGainMeters");
  if (row.avgCadenceSpm != null || cadencePts.length > 0) measuredFields.push("avgCadenceSpm"); else unavailableFields.push("avgCadenceSpm");
  if (row.caloriesKcal != null) measuredFields.push("caloriesKcal"); else unavailableFields.push("caloriesKcal");
  if (providerSplits.length > 0) measuredFields.push("splits"); else if (splits.length > 0) derivedFields.push("splits"); else unavailableFields.push("splits");
  if (matchedHr.length > 0) measuredFields.push("heartRateStream"); else unavailableFields.push("heartRateStream");
  if (telemetry?.supportedStreams.includes("speed")) measuredFields.push("speedStream"); else unavailableFields.push("speedStream");
  if (hrZones.length > 0) derivedFields.push("hrZones");

  const dataNotes: string[] = [];
  if (trimp?.note) dataNotes.push(trimp.note);
  if (merged.aggregation.method === "bucket_mean" && merged.aggregation.intervalSeconds != null) {
    dataNotes.push(`Intraday samples aggregated using ${merged.aggregation.intervalSeconds}s interval averages (${merged.aggregation.rawCount} raw -> ${merged.aggregation.returnedCount} points).`);
  }
  if (row.source === "google" && unavailableFields.includes("speedStream")) {
    dataNotes.push("High-frequency speed/cadence telemetry was not recorded by this device or exercise session.");
  }

  const markers: WorkoutMarkerItem[] = markerRows.map((m) => ({
    id: m.id,
    offsetSeconds: m.offsetSeconds,
    distanceMeters: m.distanceMeters,
    category: (m.category as WorkoutMarkerCategory) || "custom",
    note: m.note,
    discomfortSeverity: m.discomfortSeverity,
    createdAt: m.createdAt.toISOString(),
  }));

  const rec = recoveryRows[0];
  const sleep = sleepRows[0];
  const latestWt = weightRows[0];

  return {
    schemaVersion: "fitnesstrackr.workout.v1",
    metadata: {
      source: row.source,
      sourceLabel: formatSourceLabel(row.source),
      sessionId: row.sessionId,
      day: String(row.day),
      title: formatWorkoutTitle(row.title, row.exerciseType, workoutDisplayTitle(row.athleteNotes)),
      exerciseType: row.exerciseType,
      sportKind,
      startTime: row.startTime?.toISOString() ?? null,
      endTime: row.endTime?.toISOString() ?? null,
      units: "metric",
    },
    summary: {
      distanceMeters: row.distanceMeters,
      movingTimeSeconds: timing.movingTimeSeconds,
      elapsedTimeSeconds: timing.elapsedTimeSeconds,
      pausedTimeSeconds: timing.pausedTimeSeconds,
      caloriesKcal: row.caloriesKcal,
      avgHrBpm,
      maxHrBpm,
      avgPaceSecPerKm,
      avgSpeedMps,
      elevationGainMeters: row.elevationGainMeters,
      avgCadenceSpm,
      avgStrideLengthM: row.avgStrideLengthM,
      avgVerticalOscillationMm: row.avgVerticalOscillationMm,
      avgGroundContactMs: row.avgGroundContactMs,
      activeZoneMinutes: row.activeZoneMinutes,
      trimpCRaw: trimp && trimp.cRaw > 0 ? trimp.cRaw : null,
    },
    hrZones,
    pauses: timing.pauses,
    splits,
    samples: merged.samples,
    markers,
    notes: normalizeAthleteNotes(row.athleteNotes),
    optionalContext:
      latestWt || rec || sleep
        ? {
            bodyWeightKg: latestWt?.value ?? null,
            bodyWeightDay: latestWt ? String(latestWt.date) : null,
            recoveryScore: null,
            recoveryBand: null,
            sleepMinutes: sleep?.minutesAsleep ?? null,
          }
        : null,
    dataQuality: {
      measuredFields,
      derivedFields,
      unavailableFields,
      aggregation: merged.aggregation,
      telemetrySyncedAt: telemetrySyncedAt?.toISOString() ?? null,
      hrSampleCount: matchedHr.length,
      notes: dataNotes,
    },
  };
}

export async function loadWorkoutReportForOwner(
  db: AuthDatabase,
  userId: string,
  source: string,
  sessionId: string,
  options: { refreshTelemetry?: boolean } = {},
): Promise<WorkoutReportPayload | null> {
  const [row] = await db
    .select()
    .from(dailyWorkout)
    .where(and(eq(dailyWorkout.userId, userId), eq(dailyWorkout.source, source), eq(dailyWorkout.sessionId, sessionId)))
    .limit(1);
  if (!row) return null;
  return assembleWorkoutReport(db, userId, row, options);
}

export async function updateWorkoutDisplayTitle(
  db: AuthDatabase, userId: string, source: string, sessionId: string, rawTitle: unknown,
): Promise<string> {
  const displayTitle = z.string().trim().max(200).nullable().parse(rawTitle) || null;
  const [row] = await db.update(dailyWorkout).set({
    athleteNotes: sql`nullif(
      (coalesce(${dailyWorkout.athleteNotes}, '{}'::jsonb) - 'displayTitle')
      || ${JSON.stringify(displayTitle ? { displayTitle } : {})}::jsonb, '{}'::jsonb
    )`,
  }).where(and(eq(dailyWorkout.userId, userId), eq(dailyWorkout.source, source), eq(dailyWorkout.sessionId, sessionId)))
    .returning({ title: dailyWorkout.title, exerciseType: dailyWorkout.exerciseType });
  if (!row) throw new NutritionError("Workout not found.", 404);
  return formatWorkoutTitle(row.title, row.exerciseType, displayTitle);
}

export async function updateWorkoutNotes(
  db: AuthDatabase,
  userId: string,
  source: string,
  sessionId: string,
  rawNotes: unknown,
): Promise<WorkoutAthleteNotes | null> {
  const parsed = athleteNotesInputSchema.parse(rawNotes);
  const cleaned: WorkoutAthleteNotes = {
    rpe: parsed.rpe ?? null,
    fatigue: parsed.fatigue ?? null,
    terrain: parsed.terrain,
    weather: parsed.weather,
    notes: parsed.notes,
  };
  const empty =
    cleaned.rpe == null &&
    cleaned.fatigue == null &&
    !cleaned.terrain &&
    !cleaned.weather &&
    !cleaned.notes;

  const updated = await db
    .update(dailyWorkout)
    .set({ athleteNotes: sql`nullif(
      jsonb_strip_nulls(jsonb_build_object('displayTitle', ${dailyWorkout.athleteNotes}->'displayTitle'))
      || ${JSON.stringify(empty ? {} : cleaned)}::jsonb, '{}'::jsonb
    )` })
    .where(and(eq(dailyWorkout.userId, userId), eq(dailyWorkout.source, source), eq(dailyWorkout.sessionId, sessionId)))
    .returning({ sessionId: dailyWorkout.sessionId });

  if (updated.length === 0) throw new NutritionError("Workout not found.", 404);
  return empty ? null : cleaned;
}

export async function addWorkoutMarker(
  db: AuthDatabase,
  userId: string,
  source: string,
  sessionId: string,
  rawInput: unknown,
): Promise<WorkoutMarkerItem> {
  const [exists] = await db
    .select({ sessionId: dailyWorkout.sessionId })
    .from(dailyWorkout)
    .where(and(eq(dailyWorkout.userId, userId), eq(dailyWorkout.source, source), eq(dailyWorkout.sessionId, sessionId)))
    .limit(1);
  if (!exists) throw new NutritionError("Workout not found.", 404);

  const parsed = workoutMarkerInputSchema.parse(rawInput);
  const [row] = await db
    .insert(workoutMarker)
    .values({
      userId,
      source,
      sessionId,
      offsetSeconds: parsed.offsetSeconds,
      distanceMeters: parsed.distanceMeters ?? null,
      category: parsed.category,
      note: parsed.note,
      discomfortSeverity: parsed.discomfortSeverity ?? null,
    })
    .returning();

  return {
    id: row.id,
    offsetSeconds: row.offsetSeconds,
    distanceMeters: row.distanceMeters,
    category: row.category as WorkoutMarkerCategory,
    note: row.note,
    discomfortSeverity: row.discomfortSeverity,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function deleteWorkoutMarker(
  db: AuthDatabase,
  userId: string,
  markerId: string,
): Promise<boolean> {
  const deleted = await db
    .delete(workoutMarker)
    .where(and(eq(workoutMarker.id, markerId), eq(workoutMarker.userId, userId)))
    .returning({ id: workoutMarker.id });
  return deleted.length > 0;
}

function toShareSummary(row: typeof workoutShare.$inferSelect): WorkoutShareSummary {
  const now = Date.now();
  const perms = sharePermissionsSchema.catch(DEFAULT_SHARE_PERMISSIONS).parse(row.permissionsJson);
  const expired = row.expiresAt != null && row.expiresAt.getTime() <= now;
  const revoked = row.revokedAt != null;
  return {
    token: row.token,
    source: row.source,
    sessionId: row.sessionId,
    label: row.label,
    permissions: perms,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    active: !revoked && !expired,
  };
}

export function workoutShareService(db: AuthDatabase, userId: string) {
  return {
    async list(source?: string, sessionId?: string): Promise<WorkoutShareSummary[]> {
      const filters = [eq(workoutShare.userId, userId)];
      if (source) filters.push(eq(workoutShare.source, source));
      if (sessionId) filters.push(eq(workoutShare.sessionId, sessionId));
      const rows = await db
        .select()
        .from(workoutShare)
        .where(and(...filters))
        .orderBy(desc(workoutShare.createdAt))
        .limit(50);
      return rows.map(toShareSummary);
    },

    async create(rawInput: unknown): Promise<WorkoutShareSummary> {
      const input = workoutShareCreateSchema.parse(rawInput);
      const [exists] = await db
        .select({ sessionId: dailyWorkout.sessionId })
        .from(dailyWorkout)
        .where(
          and(
            eq(dailyWorkout.userId, userId),
            eq(dailyWorkout.source, input.source),
            eq(dailyWorkout.sessionId, input.sessionId),
          ),
        )
        .limit(1);
      if (!exists) throw new NutritionError("Workout not found.", 404);

      const token = randomBytes(32).toString("base64url");
      const expiresAt =
        input.expiry === "never"
          ? null
          : new Date(Date.now() + (input.expiry === "7d" ? 7 : 30) * 86_400_000);

      const [row] = await db
        .insert(workoutShare)
        .values({
          token,
          userId,
          source: input.source,
          sessionId: input.sessionId,
          label: input.label,
          permissionsJson: input.permissions,
          expiresAt,
        })
        .returning();

      return toShareSummary(row);
    },

    async revoke(token: string): Promise<boolean> {
      const updated = await db
        .update(workoutShare)
        .set({ revokedAt: new Date() })
        .where(and(eq(workoutShare.token, token), eq(workoutShare.userId, userId)))
        .returning({ token: workoutShare.token });
      return updated.length > 0;
    },
  };
}

export async function loadPublicWorkoutReport(
  db: AuthDatabase,
  token: string,
): Promise<{
  share: { createdAt: string; expiresAt: string | null; label: string };
  permissions: WorkoutSharePermissions;
  report: WorkoutReportPayload;
} | null> {
  if (!token || token.length < 16 || token.length > 128) return null;

  const [shareRow] = await db
    .select()
    .from(workoutShare)
    .where(eq(workoutShare.token, token))
    .limit(1);
  if (!shareRow) return null;
  if (shareRow.revokedAt != null) return null;
  if (shareRow.expiresAt != null && shareRow.expiresAt.getTime() <= Date.now()) return null;

  const [workoutRow] = await db
    .select()
    .from(dailyWorkout)
    .where(
      and(
        eq(dailyWorkout.userId, shareRow.userId),
        eq(dailyWorkout.source, shareRow.source),
        eq(dailyWorkout.sessionId, shareRow.sessionId),
      ),
    )
    .limit(1);
  if (!workoutRow) return null;

  const permissions = sharePermissionsSchema
    .catch(DEFAULT_SHARE_PERMISSIONS)
    .parse(shareRow.permissionsJson);

  const rawReport = await assembleWorkoutReport(db, shareRow.userId, workoutRow, {
    includeHr: permissions.heartRate,
    includeMarkers: permissions.markers,
    includeBody: permissions.body,
    includeRecovery: permissions.recovery,
    refreshTelemetry: false,
  });

  return {
    share: {
      createdAt: shareRow.createdAt.toISOString(),
      expiresAt: shareRow.expiresAt?.toISOString() ?? null,
      label: shareRow.label,
    },
    permissions,
    report: redactReportForPermissions(rawReport, permissions),
  };
}
