import { and, eq, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { appUpdates, type InboxUpdate } from "../../../lib/app-updates";
import { isSameAllowedOrigin } from "../../../lib/origins";
import { authConfigured, getAuth, getAuthConfig, getDatabase } from "../../../lib/runtime";
import { appUpdateReceipt, reminderPreference } from "../../../lib/schema";

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function viewer(request: Request) {
  if (!authConfigured()) return null;
  return (await getAuth().api.getSession({ headers: request.headers }))?.user;
}

export async function GET(request: Request) {
  const account = await viewer(request);
  if (!account) return json({ message: "Please sign in." }, 401);
  const db = getDatabase();
  const [reads, [reminders]] = await Promise.all([
    db.select({ id: appUpdateReceipt.updateId }).from(appUpdateReceipt)
      .where(and(eq(appUpdateReceipt.userId, account.id), isNotNull(appUpdateReceipt.readAt))),
    db.select({ enabled: reminderPreference.enabled }).from(reminderPreference)
      .where(eq(reminderPreference.userId, account.id)),
  ]);
  const readIds = new Set(reads.map(({ id }) => id));
  const updates: InboxUpdate[] = appUpdates(getAuthConfig().mcpEnabled).map((update) => ({
    ...update, read: readIds.has(update.id),
  }));
  return json({ updates, mealRemindersEnabled: reminders?.enabled ?? false });
}

const markReadInput = z.object({ id: z.string().min(1).max(80) }).strict();

export async function POST(request: Request) {
  const account = await viewer(request);
  if (!account) return json({ message: "Please sign in." }, 401);
  if (!isSameAllowedOrigin(request, getAuthConfig())) {
    return json({ message: "A same-origin request is required." }, 403);
  }
  const parsed = markReadInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ message: "Invalid message." }, 400);
  const { id } = parsed.data;
  if (!appUpdates(getAuthConfig().mcpEnabled).some((update) => update.id === id)) {
    return json({ message: "Update not found." }, 404);
  }
  const readAt = new Date();
  await getDatabase().insert(appUpdateReceipt).values({ userId: account.id, updateId: id, readAt })
    .onConflictDoUpdate({
      target: [appUpdateReceipt.userId, appUpdateReceipt.updateId],
      set: { readAt: sql`coalesce(${appUpdateReceipt.readAt}, excluded.read_at)` },
    });
  return json({ id, read: true });
}
