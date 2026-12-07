import { and, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { pruneExpiredAiInsights } from "./ai-insights";
import { authConfigured, getDatabase } from "./runtime";
import { googleConfigured, syncGoogleAllUsers } from "./google-health";
import { processGoogleMeals } from "./google-meal-worker";
import { hevyOAuthConfigured, syncHevyOAuth } from "./hevy";
import { processAppUpdatePush, processGoogleAccessNotices, processReminders, pushConfigured } from "./reminders";
import * as schema from "./schema";

const state = globalThis as typeof globalThis & {
  __fitnessWorker?: ReturnType<typeof setInterval>;
};

export async function processBackgroundGoogleMeals(db: Parameters<typeof processGoogleMeals>[0], limit = 10) {
  const now = new Date();
  const job = schema.googleMealSync;
  const pendingUsers = await db
    .select({ userId: job.userId, manual: sql<boolean>`bool_or(${job.manual})` })
    .from(job)
    .where(and(inArray(job.state, ["pending", "error"]), lte(job.nextAttemptAt, now),
      or(isNull(job.leasedUntil), lte(job.leasedUntil, now))))
    .groupBy(job.userId);
  if (!pendingUsers.length) return { synced: 0, skippedUsers: 0 };

  const pref = schema.nutritionPreference;
  const prefs = await db.select({ userId: pref.userId, trackingMode: pref.trackingMode, source: pref.preferredEnergySource })
    .from(pref).where(inArray(pref.userId, pendingUsers.map((row) => row.userId)));
  const prefByUser = new Map(prefs.map((row) => [row.userId, row]));

  let synced = 0;
  let skippedUsers = 0;
  for (const { userId, manual } of pendingUsers) {
    const settings = prefByUser.get(userId);
    if (!manual && (!settings || settings.trackingMode === "manual" || settings.source !== "google")) {
      skippedUsers += 1;
      continue;
    }
    const res = await processGoogleMeals(db, userId, limit);
    synced += res.synced;
  }
  return { synced, skippedUsers };
}

export function startBackgroundWork() {
  if (state.__fitnessWorker || !authConfigured() || process.env.FITNESS_BACKGROUND_WORKER === "false") return;
  let processingMeals = false;
  let processingPush = false;
  let syncingWearables = false;
  let lastPushCheck = 0;
  let lastWearableCheck = 0;
  let nextInsightExpiryCheck = 0;

  state.__fitnessWorker = setInterval(() => {
    const now = Date.now();
    const db = getDatabase();

    if (!processingMeals && googleConfigured()) {
      processingMeals = true;
      void processBackgroundGoogleMeals(db).catch(() => undefined).finally(() => { processingMeals = false; });
    }

    if (!processingPush && pushConfigured() && now - lastPushCheck >= 60_000) {
      processingPush = true;
      lastPushCheck = now;
      void Promise.allSettled([processReminders(db), processGoogleAccessNotices(db), processAppUpdatePush(db)])
        .finally(() => { processingPush = false; });
    }

    if (now >= nextInsightExpiryCheck && process.env.FITNESS_MCP_ENABLED === "true") {
      nextInsightExpiryCheck = now + 3_600_000;
      void pruneExpiredAiInsights(db, new Date(now)).catch(() => undefined);
    }

    if (syncingWearables || now - lastWearableCheck < 60_000) return;
    syncingWearables = true;
    lastWearableCheck = now;
    const syncWearables = async () => {
      if (googleConfigured()) await syncGoogleAllUsers(db).catch(() => undefined);
      if (!hevyOAuthConfigured()) return;
      const linked = schema.healthIntegration;
      const dueBefore = new Date(Date.now() - 5 * 60_000);
      const hevyUsers = await db.select({ userId: linked.userId }).from(linked)
        .where(and(eq(linked.provider, "hevy"), eq(linked.status, "connected"),
          or(isNull(linked.lastSync), lte(linked.lastSync, dueBefore))));
      for (const { userId } of hevyUsers) {
        await syncHevyOAuth(db, userId).catch(() => undefined);
      }
    };
    void syncWearables().catch(() => undefined).finally(() => { syncingWearables = false; });
  }, 15_000);
  state.__fitnessWorker.unref();
}
