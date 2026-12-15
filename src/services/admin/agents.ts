/**
 * Agent members (spec "Agent members"): an org admin creates an agent profile (no GitHub link, never
 * signs in) and issues, lists and revokes its personal tokens. Its writes are recorded under its own
 * handle, and `can()` treats it like a person with the same org and project roles. Listing, org role
 * and removal go through services/admin/people.ts. Org admins only; anyone else gets `not_found`.
 */
import { and, desc, eq } from "drizzle-orm";
import type {
  AdminPerson,
  AgentTokensInput,
  CreateAgentInput,
  CreateAgentTokenInput,
  CreateTokenOutput,
  ListTokensOutput,
  RevokeAgentTokenInput,
  TokenOutput,
} from "@/contracts";
import { apiToken } from "@/db/schema";
import { notFound } from "@/domain/errors";
import { type Ctx, nowOf } from "../context";
import { insertToken, toTokenOutput } from "../tokens";
import { requireOrgAdmin } from "./access";
import { addMember, findMember } from "./people";

export async function createAgent(ctx: Ctx, input: CreateAgentInput): Promise<AdminPerson> {
  return addMember(ctx, {
    handle: input.handle,
    kind: "agent",
    displayName: input.display_name,
    avatarUrl: input.avatar_url ?? null,
    role: input.role ?? "member",
    projects: input.projects ?? [],
  });
}

/** The org admin's organization and the agent member by handle; a person or a non-member is `not_found`. */
async function requireAgent(ctx: Ctx, handle: string) {
  const access = await requireOrgAdmin(ctx);
  const member = await findMember(ctx.db, access.org.id, handle).catch(() => null);
  if (!member || member.kind !== "agent") throw notFound(`Agent not found: @${handle}.`);
  return { orgId: access.org.id, agent: member };
}

/** The agent's tokens, newest first, revoked included. Never the secret or its hash. */
export async function listAgentTokens(ctx: Ctx, input: AgentTokensInput): Promise<ListTokensOutput> {
  const { orgId, agent } = await requireAgent(ctx, input.handle);
  const rows = await ctx.db
    .select()
    .from(apiToken)
    .where(and(eq(apiToken.organizationId, orgId), eq(apiToken.userId, agent.id)))
    .orderBy(desc(apiToken.createdAt));
  return { tokens: rows.map(toTokenOutput) };
}

/** Issues a token for the agent; the plaintext is returned once. `client_label` defaults to the handle. */
export async function createAgentToken(ctx: Ctx, input: CreateAgentTokenInput): Promise<CreateTokenOutput> {
  const { orgId, agent } = await requireAgent(ctx, input.handle);
  return insertToken(ctx.db, {
    organizationId: orgId,
    userId: agent.id,
    name: input.name,
    clientLabel: input.client_label ?? agent.handle.toLowerCase(),
  });
}

/** Revokes one of the agent's tokens. A token of anyone else is `not_found`. Idempotent. */
export async function revokeAgentToken(ctx: Ctx, input: RevokeAgentTokenInput): Promise<TokenOutput> {
  const { orgId, agent } = await requireAgent(ctx, input.handle);
  const [row] = await ctx.db
    .select()
    .from(apiToken)
    .where(and(eq(apiToken.id, input.id), eq(apiToken.organizationId, orgId), eq(apiToken.userId, agent.id)))
    .limit(1);
  if (!row) throw notFound("Token not found.");
  if (row.revokedAt) return toTokenOutput(row);
  const [updated] = await ctx.db
    .update(apiToken)
    .set({ revokedAt: nowOf(ctx) })
    .where(eq(apiToken.id, row.id))
    .returning();
  return toTokenOutput(updated);
}
