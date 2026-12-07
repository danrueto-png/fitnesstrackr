import { z } from "zod";
import { createMealGalleryShare, listMealGalleryShares, mealGalleryToken, revokeMealGalleryShare } from "../../../../lib/meal-gallery-share";
import { isSameAllowedOrigin } from "../../../../lib/origins";
import { authConfigured, getAuth, getAuthConfig, getDatabase } from "../../../../lib/runtime";

const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), ids: z.array(z.uuid()).min(1).max(20000) }),
  z.object({ action: z.literal("revoke"), token: z.string().regex(mealGalleryToken) }),
]);
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  if (!authConfigured()) return json({ message: "Setup is not configured." }, 503);
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return json({ message: "Please sign in." }, 401);
  return json({ links: await listMealGalleryShares(getDatabase(), session.user.id) });
}

export async function POST(request: Request) {
  if (!authConfigured()) return json({ message: "Setup is not configured." }, 503);
  if (!isSameAllowedOrigin(request, getAuthConfig())) return json({ message: "A same-origin request is required." }, 403);
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return json({ message: "Please sign in." }, 401);
  const input = action.safeParse(await request.json().catch(() => null));
  if (!input.success) return json({ message: "Choose which photos to share." }, 400);
  const db = getDatabase();
  if (input.data.action === "revoke") {
    return await revokeMealGalleryShare(db, session.user.id, input.data.token)
      ? json({ ok: true })
      : json({ message: "Share link not found." }, 404);
  }
  const link = await createMealGalleryShare(db, session.user.id, input.data.ids);
  return link ? json({ link }, 201) : json({ message: "Some selected photos are unavailable. Reopen the gallery and try again." }, 409);
}
