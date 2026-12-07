import { MCP_RELEASE_INFO } from "../../../lib/mcp-config";
import { chatGptInsightAuthorised, mcpMealLoggingAuthorised } from "../../../lib/mcp-connection-status";
import { authConfigured, getAuth, getAuthConfig, getDatabase } from "../../../lib/runtime";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  if (!authConfigured()) return Response.json({ connected: false }, { status: 503, headers });
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return Response.json({ connected: false }, { status: 401, headers });
  const config = getAuthConfig();
  const db = getDatabase();
  const [connected, chatGptInsights] = config.mcpEnabled ? await Promise.all([
    mcpMealLoggingAuthorised(db, session.user.id), chatGptInsightAuthorised(db, session.user.id),
  ]) : [false, false];
  return Response.json(
    {
      connected,
      chatGptInsights,
      version: MCP_RELEASE_INFO.version,
      summary: MCP_RELEASE_INFO.summary,
    },
    { headers },
  );
}
