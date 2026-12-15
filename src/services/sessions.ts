/**
 * Web sessions (spec "Auth"): one revocable row per login in `session`. The cookie carries only
 * the session id, signed with SESSION_SECRET (HMAC-SHA256), so a forged or edited cookie never
 * reaches the database lookup.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { session, type Session } from "@/db/schema";
import type { Db } from "@/db/types";

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mac(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

/** Cookie value for a session id: `<id>.<hmac>`. */
export function signSessionId(id: string, secret: string): string {
  return `${id}.${mac(id, secret)}`;
}

/** Returns the session id when the signature matches (constant-time compare), otherwise null. */
export function verifySignedSessionId(value: string | undefined | null, secret: string): string | null {
  if (!value) return null;
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  const id = value.slice(0, dot);
  if (!UUID_RE.test(id)) return null;
  const given = Buffer.from(value.slice(dot + 1));
  const expected = Buffer.from(mac(id, secret));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return id;
}

export type SessionDeps = { db: Db; now?: Date };

/** Starts a 30-day session for a user who just logged in. */
export async function createSession(
  { db, now = new Date() }: SessionDeps,
  input: { userId: string; organizationId: string },
): Promise<Session> {
  const [row] = await db
    .insert(session)
    .values({
      userId: input.userId,
      organizationId: input.organizationId,
      expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
    })
    .returning();
  return row;
}

/** The session when it exists, is not revoked and has not expired; otherwise null. */
export async function getActiveSession(
  { db, now = new Date() }: SessionDeps,
  id: string,
): Promise<Session | null> {
  if (!UUID_RE.test(id)) return null;
  const [row] = await db
    .select()
    .from(session)
    .where(and(eq(session.id, id), isNull(session.revokedAt), gt(session.expiresAt, now)))
    .limit(1);
  return row ?? null;
}

/** Revokes one session (logout). Idempotent. */
export async function revokeSession({ db, now = new Date() }: SessionDeps, id: string): Promise<void> {
  if (!UUID_RE.test(id)) return;
  await db
    .update(session)
    .set({ revokedAt: now })
    .where(and(eq(session.id, id), isNull(session.revokedAt)));
}
