import { sql } from "drizzle-orm";
import type { AuthDatabase } from "./auth";
import type { ParsedHeartRateSample, ParsedStepInterval } from "./google-health";
import { dayRange } from "./nutrition-model";

export async function reconcileGoogleHeartRate(
  db: AuthDatabase, userId: string, from: string, to: string, samples: ParsedHeartRateSample[],
) {
  const byDay = Map.groupBy(samples, (sample) => sample.day);
  for (const day of dayRange(from, to)) {
    const incoming = JSON.stringify(byDay.get(day) ?? []);
    // Filter unchanged rows before the upsert so repeated syncs don't even lock them.
    await db.execute(sql`
      WITH incoming AS MATERIALIZED (
        SELECT "recordedAt" AS recorded_at, bpm, "dataSource" AS data_source
        FROM jsonb_to_recordset(${incoming}::jsonb)
          AS samples("recordedAt" timestamptz, bpm double precision, "dataSource" text)
      ), removed AS (
        DELETE FROM heart_rate_sample stored
        WHERE stored.user_id = ${userId} AND stored.source = 'google' AND stored.day = ${day}::date
          AND NOT EXISTS (SELECT 1 FROM incoming i WHERE i.recorded_at = stored.recorded_at)
      )
      INSERT INTO heart_rate_sample (user_id, source, recorded_at, bpm, day, data_source)
      SELECT ${userId}, 'google', i.recorded_at, i.bpm, ${day}::date, i.data_source
      FROM incoming i
      WHERE NOT EXISTS (
        SELECT 1 FROM heart_rate_sample s
        WHERE s.user_id = ${userId} AND s.source = 'google' AND s.recorded_at = i.recorded_at
          AND s.day = ${day}::date AND s.bpm = i.bpm AND s.data_source = i.data_source
      )
      ON CONFLICT (user_id, source, recorded_at)
      DO UPDATE SET bpm = excluded.bpm, day = excluded.day, data_source = excluded.data_source, synced_at = now()
    `);
  }
}

export async function reconcileGoogleStepIntervals(
  db: AuthDatabase, userId: string, from: string, to: string, intervals: ParsedStepInterval[],
) {
  const byDay = Map.groupBy(intervals, (interval) => interval.day);
  for (const day of dayRange(from, to)) {
    const incoming = JSON.stringify(byDay.get(day) ?? []);
    await db.execute(sql`
      WITH incoming AS MATERIALIZED (
        SELECT "startTime" AS start_time, "endTime" AS end_time, steps, "dataSource" AS data_source
        FROM jsonb_to_recordset(${incoming}::jsonb)
          AS intervals("startTime" timestamptz, "endTime" timestamptz, steps integer, "dataSource" text)
      ), removed AS (
        DELETE FROM step_interval stored
        WHERE stored.user_id = ${userId} AND stored.source = 'google' AND stored.day = ${day}::date
          AND NOT EXISTS (
            SELECT 1 FROM incoming i WHERE (i.start_time, i.end_time) = (stored.start_time, stored.end_time)
          )
      )
      INSERT INTO step_interval (user_id, source, start_time, end_time, steps, day, data_source)
      SELECT ${userId}, 'google', i.start_time, i.end_time, i.steps, ${day}::date, i.data_source
      FROM incoming i
      WHERE NOT EXISTS (
        SELECT 1 FROM step_interval s
        WHERE s.user_id = ${userId} AND s.source = 'google'
          AND (s.start_time, s.end_time) = (i.start_time, i.end_time)
          AND s.day = ${day}::date AND s.steps = i.steps AND s.data_source = i.data_source
      )
      ON CONFLICT (user_id, source, start_time, end_time)
      DO UPDATE SET steps = excluded.steps, day = excluded.day, data_source = excluded.data_source, synced_at = now()
    `);
  }
}
