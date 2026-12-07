import { authConfigured, getDatabase } from "../../../../../lib/runtime";
import { buildAiJsonExport, buildWorkoutCsv } from "../../../../../lib/workout-export";
import { loadPublicWorkoutReport } from "../../../../../lib/workout-sharing";

export const dynamic = "force-dynamic";

const baseHeaders = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  if (!authConfigured()) {
    return Response.json({ message: "Unavailable." }, { status: 503, headers: baseHeaders });
  }
  const { token } = await context.params;
  const loaded = await loadPublicWorkoutReport(getDatabase(), token);
  if (!loaded) {
    return Response.json({ message: "Workout share link not found, expired, or revoked." }, { status: 404, headers: baseHeaders });
  }

  const url = new URL(request.url);
  const format = url.searchParams.get("format");
  const mode = url.searchParams.get("mode") === "summary" ? "summary" : "full";
  const slug = loaded.report.metadata.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "workout";
  const filenameBase = `fitnesstrackr-${loaded.report.metadata.day}-${slug.slice(0, 40)}`;

  if (format === "csv") {
    return new Response(buildWorkoutCsv(loaded.report), {
      status: 200,
      headers: {
        ...baseHeaders,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filenameBase}.csv"`,
      },
    });
  }

  if (format === "json") {
    const body = JSON.stringify(buildAiJsonExport(loaded.report, mode), null, 2);
    return new Response(body, {
      status: 200,
      headers: {
        ...baseHeaders,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filenameBase}-${mode}.json"`,
      },
    });
  }

  return Response.json(loaded, { status: 200, headers: baseHeaders });
}
