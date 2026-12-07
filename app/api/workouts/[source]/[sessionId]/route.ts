import { z } from "zod";
import { NutritionError } from "../../../../../lib/nutrition-data";
import { isSameAllowedOrigin } from "../../../../../lib/origins";
import { authConfigured, getAuth, getAuthConfig, getDatabase } from "../../../../../lib/runtime";
import {
  loadWorkoutReportForOwner,
  updateWorkoutDisplayTitle,
  updateWorkoutNotes,
  workoutShareService,
} from "../../../../../lib/workout-sharing";

export const dynamic = "force-dynamic";

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ source: string; sessionId: string }> },
) {
  if (!authConfigured()) return json({ message: "Setup is not configured." }, 503);
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return json({ message: "Please sign in." }, 401);

  const { source: rawSource, sessionId: rawSessionId } = await context.params;
  const source = decodeURIComponent(rawSource);
  const sessionId = decodeURIComponent(rawSessionId);
  const url = new URL(request.url);
  const refreshTelemetry = url.searchParams.get("refreshTelemetry") === "1";

  const db = getDatabase();
  const [report, shares] = await Promise.all([
    loadWorkoutReportForOwner(db, session.user.id, source, sessionId, { refreshTelemetry }),
    workoutShareService(db, session.user.id).list(source, sessionId),
  ]);
  if (!report) return json({ message: "Workout not found." }, 404);
  return json({ report, shares });
}

export async function PATCH(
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
  if (body.length > 32_768) return json({ message: "Notes request is too large." }, 413);
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return json({ message: "Invalid notes payload." }, 400);
  }

  const { source: rawSource, sessionId: rawSessionId } = await context.params;
  const source = decodeURIComponent(rawSource);
  const sessionId = decodeURIComponent(rawSessionId);

  const db = getDatabase();
  if (payload && typeof payload === "object" && "displayTitle" in payload) {
    try {
      const title = await updateWorkoutDisplayTitle(db, session.user.id, source, sessionId, payload.displayTitle);
      return json({ title });
    } catch (err) {
      if (err instanceof z.ZodError) return json({ message: "Use a workout name of up to 200 characters." }, 400);
      if (err instanceof NutritionError) return json({ message: err.message }, err.status);
      return json({ message: "Could not save the workout name." }, 500);
    }
  }
  try {
    const notes = await updateWorkoutNotes(db, session.user.id, source, sessionId, payload);
    return json({ notes });
  } catch (err) {
    if (err instanceof z.ZodError) return json({ message: "Invalid workout notes." }, 400);
    if (err instanceof NutritionError) return json({ message: err.message }, err.status);
    return json({ message: "Could not save workout notes." }, 500);
  }
}
