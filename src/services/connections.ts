/**
 * The person's agent connections (Agentes screen, A4): one row per OAuth grant, that is per approved
 * authorization, each with the nickname the person gave it.
 * Each person sees and disconnects only their own, like personal tokens; no `can()` cell applies.
 */
import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { AgentUse, ConnectionOutput, DisconnectInput, RenameConnectionInput } from "@/contracts/oauth";
import { apiToken, oauthGrant, type OAuthGrant } from "@/db/schema";
import { notFound } from "@/domain/errors";
import { nowOf, type Ctx } from "./context";
import { liveGrantSql, revokeGrant } from "./oauth";

function toOutput(row: OAuthGrant): ConnectionOutput {
  return {
    id: row.id,
    client_name: row.clientName,
    client_label: row.clientLabel,
    nickname: row.nickname,
    connected_at: row.createdAt.toISOString(),
    last_used_at: row.lastUsedAt?.toISOString() ?? null,
  };
}

/** Live connections of the actor (`liveGrantSql`), most recently used first. */
export async function listConnections(ctx: Ctx): Promise<{ connections: ConnectionOutput[] }> {
  const rows = await ctx.db
    .select()
    .from(oauthGrant)
    .where(
      and(
        eq(oauthGrant.organizationId, ctx.actor.organizationId),
        eq(oauthGrant.userId, ctx.actor.userId),
        liveGrantSql(nowOf(ctx)),
      ),
    )
    .orderBy(desc(sql`coalesce(${oauthGrant.lastUsedAt}, ${oauthGrant.createdAt})`));
  return { connections: rows.map(toOutput) };
}

/** Ends one of the actor's connections and revokes its tokens. Someone else's is `not_found`. Idempotent. */
export async function disconnect(ctx: Ctx, input: DisconnectInput): Promise<void> {
  const [row] = await ctx.db
    .select({ id: oauthGrant.id })
    .from(oauthGrant)
    .where(
      and(
        eq(oauthGrant.id, input.id),
        eq(oauthGrant.organizationId, ctx.actor.organizationId),
        eq(oauthGrant.userId, ctx.actor.userId),
      ),
    )
    .limit(1);
  if (!row) throw notFound("Connection not found.");
  await revokeGrant(ctx.db, row.id, nowOf(ctx), true);
}

/** Renames one of the actor's active connections. Someone else's, or a disconnected one, is `not_found`. */
export async function renameConnection(ctx: Ctx, input: RenameConnectionInput): Promise<ConnectionOutput> {
  const [row] = await ctx.db
    .update(oauthGrant)
    .set({ nickname: input.nickname })
    .where(
      and(
        eq(oauthGrant.id, input.id),
        eq(oauthGrant.organizationId, ctx.actor.organizationId),
        eq(oauthGrant.userId, ctx.actor.userId),
        isNull(oauthGrant.revokedAt),
      ),
    )
    .returning();
  if (!row) throw notFound("Connection not found.");
  return toOutput(row);
}

/**
 * The actor's most recently used agent credential, OAuth connection or personal token, or null.
 * For the sidebar's agent line. An OAuth connection counts from its approval while it is live
 * (`liveGrantSql`), like the Agentes list, so a connection not used yet still shows as connected.
 */
export async function latestAgentUse(ctx: Ctx): Promise<AgentUse | null> {
  const grantAt = sql<Date>`coalesce(${oauthGrant.lastUsedAt}, ${oauthGrant.createdAt})`.mapWith(oauthGrant.createdAt);
  const [grant] = await ctx.db
    .select({ label: oauthGrant.clientLabel, at: grantAt })
    .from(oauthGrant)
    .where(
      and(
        eq(oauthGrant.organizationId, ctx.actor.organizationId),
        eq(oauthGrant.userId, ctx.actor.userId),
        liveGrantSql(nowOf(ctx)),
      ),
    )
    .orderBy(desc(grantAt))
    .limit(1);
  const [token] = await ctx.db
    .select({ label: apiToken.clientLabel, at: apiToken.lastUsedAt })
    .from(apiToken)
    .where(
      and(
        eq(apiToken.organizationId, ctx.actor.organizationId),
        eq(apiToken.userId, ctx.actor.userId),
        isNull(apiToken.revokedAt),
        isNotNull(apiToken.lastUsedAt),
      ),
    )
    .orderBy(desc(apiToken.lastUsedAt))
    .limit(1);
  const latest = [grant, token]
    .filter((r): r is { label: string | null; at: Date } => !!r?.at)
    .sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  return latest ? { client_label: latest.label, last_used_at: latest.at.toISOString() } : null;
}
