import { z } from "zod";
import { NutritionError } from "../../../../../../lib/nutrition-data";
import { isSameAllowedOrigin } from "../../../../../../lib/origins";
import { authConfigured, getAuth, getAuthConfig, getDatabase } from "../../../../../../lib/runtime";
import { addWorkoutMarker, deleteWorkoutMarker } from "../../../../../../lib/workout-sharing";

export const dynamic = "force-dynamic";

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ source: string; sessionId: string }> },
) {
  if (!authConfigured()) return json({ message: "Setup is not configured." }, 503);
  if (!isSameAllowedOrigin(request, getAuthConfig())) {
    return json({ message: "A same-origin request is required." }, 403);
  }
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return json({ message: "Please sign in." }, 401);

  const body = await request.text();
  if (body.length > 16_384) return json({ message: "Marker request is too large." }, 413);
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return json({ message: "Invalid marker payload." }, 400);
  }

  const { source: rawSource, sessionId: rawSessionId } = await context.params;
  const source = decodeURIComponent(rawSource);
  const sessionId = decodeURIComponent(rawSessionId);

  try {
    const marker = await addWorkoutMarker(getDatabase(), session.user.id, source, sessionId, payload);
    return json({ marker }, 201);
  } catch (err) {
    if (err instanceof z.ZodError) return json({ message: "Check marker offset and severity." }, 400);
    if (err instanceof NutritionError) return json({ message: err.message }, err.status);
    return json({ message: "Could not save workout marker." }, 500);
  }
}

export async function DELETE(request: Request) {
  if (!authConfigured()) return json({ message: "Setup is not configured." }, 503);
  if (!isSameAllowedOrigin(request, getAuthConfig())) {
    return json({ message: "A same-origin request is required." }, 403);
  }
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return json({ message: "Please sign in." }, 401);

  const url = new URL(request.url);
  let markerId = url.searchParams.get("id")?.trim() ?? "";
  if (!markerId) {
    try {
      const body = (await request.json()) as { id?: unknown };
      if (typeof body?.id === "string") markerId = body.id.trim();
    } catch {
      markerId = "";
    }
  }
  if (!/^[0-9a-f-]{36}$/i.test(markerId)) {
    return json({ message: "Valid marker ID is required." }, 400);
  }

  const deleted = await deleteWorkoutMarker(getDatabase(), session.user.id, markerId);
  if (!deleted) return json({ message: "Marker not found." }, 404);
  return json({ deleted: true });
}
