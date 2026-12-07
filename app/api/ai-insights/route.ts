import { z } from "zod";
import { markAiInsightRead, setAiInsightsEnabled } from "../../../lib/ai-insights";
import { insightIdentityInput } from "../../../lib/insight-model";
import { isSameAllowedOrigin } from "../../../lib/origins";
import { chatGptInsightAuthorised } from "../../../lib/mcp-connection-status";
import { authConfigured, getAuth, getAuthConfig, getDatabase } from "../../../lib/runtime";

const input = z.object({ enabled: z.boolean() }).strict();
const json = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { "Cache-Control": "private, no-store" },
});

async function insightSession(request: Request) {
  if (!authConfigured()) return json({ message: "Insight settings are unavailable." }, 404);
  if (!isSameAllowedOrigin(request, getAuthConfig())) return json({ message: "A same-origin request is required." }, 403);
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return json({ message: "Please sign in." }, 401);
  return session;
}

export async function PUT(request: Request) {
  const session = await insightSession(request);
  if (session instanceof Response) return session;
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ message: "Invalid AI insight setting." }, 400);
  const db = getDatabase();
  const allowAi = getAuthConfig().mcpEnabled;
  if (!allowAi) return json({ message: "AI assistants are unavailable." }, 404);
  if (parsed.data.enabled && !(await chatGptInsightAuthorised(db, session.user.id))) {
    return json({ message: "Connect ChatGPT and allow it to save changes before turning on AI insights." }, 403);
  }
  return json(await setAiInsightsEnabled(db, session.user.id, parsed.data.enabled));
}

async function readInsight(request: Request, legacyDismiss = false) {
  const session = await insightSession(request);
  if (session instanceof Response) return session;
  const parsed = insightIdentityInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ message: "Invalid insight." }, 400);
  await markAiInsightRead(getDatabase(), session.user.id, parsed.data.topic, parsed.data.id);
  return json(legacyDismiss ? { dismissed: true } : { read: true });
}

export function PATCH(request: Request) {
  return readInsight(request);
}

export function DELETE(request: Request) {
  return readInsight(request, true);
}
