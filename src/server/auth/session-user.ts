/**
 * Current web user for Next server components and server functions.
 * Reads the request cookie, so call it inside a <Suspense> boundary (cacheComponents is on).
 */
import { cookies } from "next/headers";
import { getDb } from "@/db/client";
import type { User } from "@/db/schema";
import type { Actor } from "@/services/context";
import { SESSION_COOKIE } from "./config";
import { resolveSessionCookie, WEB_CLIENT } from "./middleware";

export type SessionUser = { user: User; actor: Actor; sessionId: string };

/** The logged-in user, or null when there is no valid, unrevoked, unexpired session. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const value = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!value) return null;
  const session = await resolveSessionCookie(getDb(), value);
  if (!session) return null;
  return {
    user: session.user,
    sessionId: session.sessionId,
    actor: { userId: session.user.id, organizationId: session.organizationId, client: WEB_CLIENT },
  };
}
