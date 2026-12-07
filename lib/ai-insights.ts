import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { AuthDatabase } from "./auth";
import { defaultInsightSettings, insightRetentionDays, type AiInsightSettings, type InsightTopic } from "./insight-model";
import { chatGptInsightAuthorised } from "./mcp-connection-status";
import { aiInsightPreference } from "./schema";

export async function getAiInsightSettings(db: AuthDatabase, userId: string, allowAi = true, requireConnection = false): Promise<AiInsightSettings> {
  const [row] = await db.select().from(aiInsightPreference).where(eq(aiInsightPreference.userId, userId));
  if (!row) return defaultInsightSettings;
  const enabled = allowAi && row.enabled;
  const active = enabled && (!requireConnection || await chatGptInsightAuthorised(db, userId));
  return { enabled, active, insights: active ? row.insights : {} };
}

export async function setAiInsightsEnabled(db: AuthDatabase, userId: string, enabled: boolean): Promise<AiInsightSettings> {
  const [row] = await db.insert(aiInsightPreference).values({ userId, enabled }).onConflictDoUpdate({
    target: aiInsightPreference.userId,
    set: enabled ? { enabled } : { enabled, insights: {} },
  }).returning();
  return { enabled: row.enabled, active: row.enabled, insights: row.insights };
}

export async function saveAiInsight(db: AuthDatabase, userId: string, topic: InsightTopic, day: string, detail: string, title?: string) {
  const id = createHash("sha256").update(JSON.stringify([topic, day, detail])).digest("hex");
  const value = JSON.stringify({ [topic]: { id, day, title, detail, savedAt: new Date().toISOString() } });
  const existingId = sql`${aiInsightPreference.insights} -> ${topic}::text ->> 'id'`;
  const [row] = await db.update(aiInsightPreference).set({
    insights: sql`CASE WHEN ${existingId} = ${id} THEN ${aiInsightPreference.insights} ELSE ${aiInsightPreference.insights} || ${value}::jsonb END`,
  })
    .where(and(eq(aiInsightPreference.userId, userId), eq(aiInsightPreference.enabled, true)))
    .returning({ enabled: aiInsightPreference.enabled });
  return Boolean(row);
}

export async function markAiInsightRead(db: AuthDatabase, userId: string, topic: InsightTopic, id: string) {
  await db.update(aiInsightPreference).set({
    insights: sql`jsonb_set(${aiInsightPreference.insights}, ARRAY[${topic}::text, 'read'], 'true'::jsonb)`,
  }).where(and(eq(aiInsightPreference.userId, userId), sql`${aiInsightPreference.insights} -> ${topic}::text ->> 'id' = ${id}`));
}

export async function pruneExpiredAiInsights(db: AuthDatabase, now = new Date()) {
  const cutoff = new Date(now.getTime() - insightRetentionDays * 86_400_000).toISOString();
  await db.update(aiInsightPreference).set({
    insights: sql`(
      select coalesce(jsonb_object_agg(topic, item), '{}'::jsonb)
      from jsonb_each(${aiInsightPreference.insights}) as entry(topic, item)
      where entry.item ->> 'savedAt' > ${cutoff}
    )`,
  }).where(sql`exists (
    select 1 from jsonb_each(${aiInsightPreference.insights}) as entry(topic, item)
    where entry.item ->> 'savedAt' <= ${cutoff}
  )`);
}
