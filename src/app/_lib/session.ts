import { connection } from "next/server";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/db/client";
import { getSessionUser, type SessionUser } from "@/server/auth/session-user";
import type { Ctx } from "@/services/context";

/**
 * The logged-in web user for this request (deduplicated), or null. Call inside a <Suspense>.
 * `connection()` first: the session check compares expiry with the current time, which must
 * never run while a shell is prerendered (cookies alone can be available to a prefetch).
 */
export const currentUser = cache(async (): Promise<SessionUser | null> => {
  await connection();
  return getSessionUser();
});

/** The logged-in user and a service ctx; redirects to "/" (login) when there is no session. */
export async function requireUser(): Promise<SessionUser & { ctx: Ctx }> {
  const session = await currentUser();
  if (!session) redirect("/");
  return { ...session, ctx: { db: getDb(), actor: session.actor } };
}
