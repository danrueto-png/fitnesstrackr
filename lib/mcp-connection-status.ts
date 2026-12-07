import { and, arrayContains, eq, gt, isNull, sql } from "drizzle-orm";
import type { AuthDatabase } from "./auth";
import { isChatGptMcpClient, readScope, writeScope } from "./mcp-config";
import { mcpRevocation, oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken, session } from "./schema";
// Checks this user's current logging authorisation, not ChatGPT's live availability.
export async function mcpMealLoggingAuthorised(db: AuthDatabase, userId: string): Promise<boolean> {
  return mcpGrantAuthorised(db, userId, [readScope, writeScope], false);
}

export async function chatGptInsightAuthorised(db: AuthDatabase, userId: string): Promise<boolean> {
  return mcpGrantAuthorised(db, userId, [readScope, writeScope], true);
}

async function mcpGrantAuthorised(db: AuthDatabase, userId: string, scopes: string[], chatGptOnly: boolean) {
  const now = new Date();
  const [revocation] = await db.select({ at: mcpRevocation.revokedAt }).from(mcpRevocation).where(eq(mcpRevocation.userId, userId));
  async function validGrant(token: typeof oauthRefreshToken | typeof oauthAccessToken) {
    const grants = db.selectDistinct({ redirectUris: oauthClient.redirectUris }).from(token)
      .innerJoin(oauthClient, eq(oauthClient.clientId, token.clientId))
      .innerJoin(oauthConsent, and(eq(oauthConsent.clientId, token.clientId), eq(oauthConsent.userId, userId)))
      .innerJoin(session, and(eq(session.id, token.sessionId), eq(session.userId, userId)))
      .where(and(eq(token.userId, userId), isNull(token.revoked), gt(token.expiresAt, now),
        gt(session.expiresAt, now), sql`coalesce(${oauthClient.disabled}, false) = false`,
        arrayContains(token.scopes, scopes),
        arrayContains(oauthConsent.scopes, scopes),
        revocation ? gt(token.createdAt, revocation.at) : undefined,
      ));
    return chatGptOnly ? grants : grants.limit(1);
  }
  const [refresh, access] = await Promise.all([validGrant(oauthRefreshToken), validGrant(oauthAccessToken)]);
  return [...refresh, ...access].some((grant) => !chatGptOnly || isChatGptMcpClient(grant.redirectUris));
}
