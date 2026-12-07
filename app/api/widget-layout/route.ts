import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { isSameAllowedOrigin } from "../../../lib/origins";
import { authConfigured, getAuth, getAuthConfig, getDatabase } from "../../../lib/runtime";
import { dashboardWidgetLayout } from "../../../lib/schema";
import { bodyWidgets, trainingWidgets } from "../../../lib/widget-layout";

const widgetLayoutInput = z.object({
  tab: z.enum(["body", "training"]),
  items: z.array(z.object({ id: z.string().max(40), visible: z.boolean() }).strict()).max(32).nullable(),
}).strict().refine(({ tab, items }) => {
  if (items === null) return true;
  const allowed = new Set((tab === "body" ? bodyWidgets : trainingWidgets).map(({ id }) => id));
  return items.length === new Set(items.map(({ id }) => id)).size && items.every(({ id }) => allowed.has(id));
}, { path: ["items"] });

export async function PUT(request: Request) {
  const json = (data: unknown, status = 200) => Response.json(data, {
    status, headers: { "Cache-Control": "private, no-store" },
  });
  const account = authConfigured() ? (await getAuth().api.getSession({ headers: request.headers }))?.user : null;
  if (!account) return json({ message: "Please sign in." }, 401);
  if (!isSameAllowedOrigin(request, getAuthConfig())) return json({ message: "A same-origin request is required." }, 403);

  const parsed = widgetLayoutInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ message: "Invalid widget layout." }, 400);
  const { tab, items } = parsed.data;
  const db = getDatabase();
  if (items === null) {
    await db.delete(dashboardWidgetLayout).where(and(
      eq(dashboardWidgetLayout.userId, account.id), eq(dashboardWidgetLayout.tab, tab),
    ));
  } else {
    await db.insert(dashboardWidgetLayout).values({ userId: account.id, tab, items })
      .onConflictDoUpdate({ target: [dashboardWidgetLayout.userId, dashboardWidgetLayout.tab], set: { items } });
  }
  return json({ saved: true });
}
