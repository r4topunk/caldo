/**
 * Agent state per person for Administração (A7), computed from what exists: a GitHub identity
 * (the person has logged in) and the agent credentials they used, personal tokens and OAuth
 * connections alike. An agent member never logs in, so it counts as joined from the start: its state
 * is `no_agent` until one of its tokens is used. Org admins only; callers check.
 */
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { AgentState } from "@/contracts/admin";
import { apiToken, identity, oauthGrant, user } from "@/db/schema";
import type { Db } from "@/db/types";
import { liveGrantSql } from "../oauth";

/** One agent credential that was used: its client label and when. */
export type CredentialUse = { client_label: string | null; last_used_at: Date };

/**
 * No login = `not_joined`; logged in but no credential used = `no_agent`; otherwise `connected`
 * with the distinct client labels, most recently used first.
 */
export function agentStateOf(input: { joined: boolean; uses: CredentialUse[] }): AgentState {
  if (!input.joined) return { state: "not_joined", clients: [], last_used_at: null };
  if (input.uses.length === 0) return { state: "no_agent", clients: [], last_used_at: null };
  const sorted = [...input.uses].sort((a, b) => b.last_used_at.getTime() - a.last_used_at.getTime());
  const clients: string[] = [];
  for (const use of sorted) {
    if (use.client_label && !clients.includes(use.client_label)) clients.push(use.client_label);
  }
  return { state: "connected", clients, last_used_at: sorted[0].last_used_at.toISOString() };
}

/** Logins and credential uses of the given people, in four queries. */
export async function loadAgentInputs(
  db: Db,
  organizationId: string,
  userIds: string[],
  now: Date = new Date(),
): Promise<Map<string, { joined: boolean; uses: CredentialUse[] }>> {
  const result = new Map(userIds.map((id) => [id, { joined: false, uses: [] as CredentialUse[] }]));
  if (userIds.length === 0) return result;

  const logins = await db
    .select({ userId: identity.userId })
    .from(identity)
    .where(and(eq(identity.provider, "github"), inArray(identity.userId, userIds)));
  for (const row of logins) result.get(row.userId)!.joined = true;
  const agents = await db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.kind, "agent"), inArray(user.id, userIds)));
  for (const row of agents) result.get(row.id)!.joined = true;

  // Revoked tokens are not a connected agent any more.
  const tokens = await db
    .select({ userId: apiToken.userId, clientLabel: apiToken.clientLabel, lastUsedAt: apiToken.lastUsedAt })
    .from(apiToken)
    .where(
      and(
        eq(apiToken.organizationId, organizationId),
        inArray(apiToken.userId, userIds),
        isNull(apiToken.revokedAt),
        isNotNull(apiToken.lastUsedAt),
      ),
    );
  for (const t of tokens) {
    if (t.lastUsedAt) result.get(t.userId)!.uses.push({ client_label: t.clientLabel, last_used_at: t.lastUsedAt });
  }

  // OAuth connections (A4): only live grants (`liveGrantSql`); a revoked grant, or one whose tokens
  // all expired (left behind by a later sign-in), is not a connected agent.
  const grants = await db
    .select({ userId: oauthGrant.userId, clientLabel: oauthGrant.clientLabel, lastUsedAt: oauthGrant.lastUsedAt })
    .from(oauthGrant)
    .where(
      and(
        eq(oauthGrant.organizationId, organizationId),
        inArray(oauthGrant.userId, userIds),
        liveGrantSql(now),
        isNotNull(oauthGrant.lastUsedAt),
      ),
    );
  for (const g of grants) {
    if (g.lastUsedAt) result.get(g.userId)!.uses.push({ client_label: g.clientLabel, last_used_at: g.lastUsedAt });
  }
  return result;
}

/** Agent state of each given person. */
export async function agentStates(
  db: Db,
  organizationId: string,
  userIds: string[],
  now: Date = new Date(),
): Promise<Map<string, AgentState>> {
  const inputs = await loadAgentInputs(db, organizationId, userIds, now);
  return new Map([...inputs].map(([id, input]) => [id, agentStateOf(input)]));
}
