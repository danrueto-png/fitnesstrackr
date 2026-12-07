import { z } from "zod";
import { NutritionError } from "../../../../lib/nutrition-data";
import { isSameAllowedOrigin } from "../../../../lib/origins";
import { authConfigured, getAuth, getAuthConfig, getDatabase } from "../../../../lib/runtime";
import { workoutShareService } from "../../../../lib/workout-sharing";

export const dynamic = "force-dynamic";

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    source: z.string().trim().min(1).max(60),
    sessionId: z.string().trim().min(1).max(200),
    label: z.string().trim().max(120).optional(),
    permissions: z.unknown(),
    expiry: z.enum(["7d", "30d", "never"]).optional(),
  }),
  z.object({
    action: z.literal("revoke"),
    token: z.string().trim().min(16).max(128),
  }),
]);

export async function GET(request: Request) {
  if (!authConfigured()) return json({ message: "Setup is not configured." }, 503);
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return json({ message: "Please sign in." }, 401);

  const url = new URL(request.url);
  const source = url.searchParams.get("source") ?? undefined;
  const sessionId = url.searchParams.get("sessionId") ?? undefined;
  const shares = await workoutShareService(getDatabase(), session.user.id).list(source, sessionId);
  return json({ shares });
}

export async function POST(request: Request) {
  if (!authConfigured()) return json({ message: "Setup is not configured." }, 503);
  if (!isSameAllowedOrigin(request, getAuthConfig())) {
    return json({ message: "A same-origin request is required." }, 403);
  }
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return json({ message: "Please sign in." }, 401);

  const body = await request.text();
  if (body.length > 32_768) return json({ message: "Share request is too large." }, 413);
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return json({ message: "Invalid share request." }, 400);
  }

  const parsed = postSchema.safeParse(payload);
  if (!parsed.success) return json({ message: "Invalid share request." }, 400);

  const service = workoutShareService(getDatabase(), session.user.id);
  try {
    if (parsed.data.action === "revoke") {
      const revoked = await service.revoke(parsed.data.token);
      if (!revoked) return json({ message: "Share link not found." }, 404);
      return json({ revoked: true });
    }
    const share = await service.create(parsed.data);
    return json({ share }, 201);
  } catch (err) {
    if (err instanceof z.ZodError) return json({ message: "Invalid share permissions." }, 400);
    if (err instanceof NutritionError) return json({ message: err.message }, err.status);
    return json({ message: "Could not update share link." }, 500);
  }
}
