/**
 * Personal access tokens for agents (spec "Auth", v0): `caldo_pat_` + 32 random bytes (base64url).
 * The plaintext is returned once on create; only its SHA-256 hash and a short display prefix are stored.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { TOKEN_PREFIX, type CreateTokenOutput, type TokenOutput } from "@/contracts/tokens";
import { apiToken, type ApiToken, orgMember } from "@/db/schema";
import type { Db } from "@/db/types";
import { forbidden, missingFields, notFound } from "@/domain/errors";
import type { Ctx } from "./context";

/** `last_used_at` is written at most once per this interval. */
export const LAST_USED_RESOLUTION_MS = 60_000;

/** Characters after `caldo_pat_` kept as the visible prefix. */
const DISPLAY_CHARS = 6;

export function hashToken(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export function generateTokenSecret(): string {
  return TOKEN_PREFIX + randomBytes(32).toString("base64url");
}

export function toTokenOutput(row: ApiToken): TokenOutput {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    client_label: row.clientLabel,
    created_at: row.createdAt.toISOString(),
    last_used_at: row.lastUsedAt?.toISOString() ?? null,
    revoked_at: row.revokedAt?.toISOString() ?? null,
  };
}

/** Input as parsed by `CreateTokenInput`; `client_label` is required here even though the schema allows omitting it. */
export type CreateTokenServiceInput = { name: string; client_label?: string };

export async function createToken(
  ctx: Ctx,
  input: CreateTokenServiceInput,
): Promise<CreateTokenOutput> {
  const missing = [
    ...(input.name?.trim() ? [] : ["name"]),
    ...(input.client_label ? [] : ["client_label"]),
  ];
  if (missing.length > 0) {
    throw missingFields(`To create the token, missing: ${missing.join(", ")}`, missing);
  }
  // Only organization members connect agents (matches the OAuth consent): a removed person cannot mint one.
  const [member] = await ctx.db
    .select({ userId: orgMember.userId })
    .from(orgMember)
    .where(and(eq(orgMember.organizationId, ctx.actor.organizationId), eq(orgMember.userId, ctx.actor.userId)))
    .limit(1);
  if (!member) {
    throw forbidden("Your account is not part of the organization in Caldo. Ask an admin to add you.");
  }
  return insertToken(ctx.db, {
    organizationId: ctx.actor.organizationId,
    userId: ctx.actor.userId,
    name: input.name,
    clientLabel: input.client_label!,
  });
}

/**
 * Mints a token for a user: a fresh secret, stored as its hash plus the display prefix. Callers
 * authorize first (the actor for themself, or an org admin for an agent member).
 */
export async function insertToken(
  db: Db,
  input: { organizationId: string; userId: string; name: string; clientLabel: string },
): Promise<CreateTokenOutput> {
  const secret = generateTokenSecret();
  const [row] = await db
    .insert(apiToken)
    .values({
      organizationId: input.organizationId,
      userId: input.userId,
      name: input.name.trim(),
      tokenHash: hashToken(secret),
      prefix: secret.slice(0, TOKEN_PREFIX.length + DISPLAY_CHARS),
      clientLabel: input.clientLabel,
    })
    .returning();
  return { token: toTokenOutput(row), secret };
}

/** The actor's tokens, newest first, revoked included. Never returns the secret or its hash. */
export async function listTokens(ctx: Ctx): Promise<{ tokens: TokenOutput[] }> {
  const rows = await ctx.db
    .select()
    .from(apiToken)
    .where(eq(apiToken.userId, ctx.actor.userId))
    .orderBy(desc(apiToken.createdAt));
  return { tokens: rows.map(toTokenOutput) };
}

/** Revokes one of the actor's own tokens. Someone else's token is `not_found`. Idempotent. */
export async function revokeToken(ctx: Ctx, input: { id: string }): Promise<TokenOutput> {
  const [row] = await ctx.db
    .select()
    .from(apiToken)
    .where(and(eq(apiToken.id, input.id), eq(apiToken.userId, ctx.actor.userId)))
    .limit(1);
  if (!row) throw notFound("Token not found.");
  if (row.revokedAt) return toTokenOutput(row);
  const [updated] = await ctx.db
    .update(apiToken)
    .set({ revokedAt: new Date() })
    .where(eq(apiToken.id, row.id))
    .returning();
  return toTokenOutput(updated);
}

/**
 * Resolves a plaintext token to its row, or null when unknown, malformed or revoked.
 * Updates `last_used_at` at most once a minute. Runs before an actor exists, so it takes only the db.
 */
export async function verifyToken(
  { db, now = new Date() }: { db: Db; now?: Date },
  secret: string,
): Promise<ApiToken | null> {
  if (!secret.startsWith(TOKEN_PREFIX)) return null;
  const [row] = await db
    .select()
    .from(apiToken)
    .where(and(eq(apiToken.tokenHash, hashToken(secret)), isNull(apiToken.revokedAt)))
    .limit(1);
  if (!row) return null;
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() >= LAST_USED_RESOLUTION_MS) {
    await db.update(apiToken).set({ lastUsedAt: now }).where(eq(apiToken.id, row.id));
    return { ...row, lastUsedAt: now };
  }
  return row;
}
