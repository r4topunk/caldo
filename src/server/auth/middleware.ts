/**
 * Request authentication for every Hono route file.
 *
 * Two credentials resolve to the same `Actor` ({ userId, organizationId, client }):
 * - `Authorization: Bearer caldo_pat_…` (agents): client = the token's client_label.
 * - the signed session cookie (web): client = "web".
 *
 * Usage in a route file:
 *   api.use("/cards/*", requireActor);
 *   api.get("/cards", (c) => listCards({ db: getRequestDb(c), actor: c.get("actor") }, …));
 *
 * Tests inject a database by setting the `db` variable before these middlewares run.
 */
import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { getDb } from "@/db/client";
import type { User } from "@/db/schema";
import type { Db } from "@/db/types";
import type { Actor } from "@/services/context";
import { getActiveSession, verifySignedSessionId } from "@/services/sessions";
import { verifyToken } from "@/services/tokens";
import { getUserById, resolveUserOrganizationId } from "@/services/users";
import { appOrigin, SESSION_COOKIE, sessionSecret } from "./config";

export type AuthVariables = {
  /** Optional override (tests); otherwise the production database from getDb(). */
  db?: Db;
  actor: Actor;
  authUser: User;
  /** Set when the request was authenticated by the session cookie. */
  sessionId?: string;
};
export type AuthEnv = { Variables: AuthVariables };

export type Authenticated = {
  actor: Actor;
  user: User;
  via: "token" | "session";
  sessionId?: string;
};

export const WEB_CLIENT = "web";
/** Fallback client label for a token created without one (the schema allows null). */
const UNLABELED_TOKEN_CLIENT = "api";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function getRequestDb(c: Context): Db {
  return (c.get("db") as Db | undefined) ?? getDb();
}

function unauthorized(c: Context) {
  return c.json(
    { code: "forbidden", message: "Sign in or send a valid token (Authorization: Bearer caldo_pat_…)." },
    401,
  );
}

function crossOrigin(c: Context) {
  return c.json({ code: "forbidden", message: "Request origin not allowed." }, 403);
}

/** Same-origin check for state-changing, cookie-authenticated requests: Origin must equal APP_URL. */
export function isSameOrigin(c: Context): boolean {
  const origin = c.req.header("origin");
  return !!origin && origin === appOrigin();
}

/** Session cookie value → active session and its user, or null. Shared with getSessionUser(). */
export async function resolveSessionCookie(
  db: Db,
  cookieValue: string | undefined,
  now: Date = new Date(),
): Promise<{ sessionId: string; user: User; organizationId: string } | null> {
  if (!cookieValue) return null;
  const id = verifySignedSessionId(cookieValue, sessionSecret());
  if (!id) return null;
  const row = await getActiveSession({ db, now }, id);
  if (!row) return null;
  const user = await getUserById(db, row.userId);
  if (!user) return null;
  return { sessionId: row.id, user, organizationId: await resolveUserOrganizationId(db, user) };
}

/** Resolves the bearer token or the session cookie. A present but invalid bearer never falls back to the cookie. */
export async function authenticate(c: Context): Promise<Authenticated | null> {
  const header = c.req.header("authorization");
  if (header !== undefined) {
    const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
    if (!match) return null;
    const db = getRequestDb(c);
    const token = await verifyToken({ db }, match[1]);
    if (!token) return null;
    const user = await getUserById(db, token.userId);
    if (!user) return null;
    return {
      via: "token",
      user,
      actor: {
        userId: user.id,
        organizationId: await resolveUserOrganizationId(db, user),
        client: token.clientLabel ?? UNLABELED_TOKEN_CLIENT,
      },
    };
  }

  // No credential at all: answer 401 without opening the database.
  const cookie = getCookie(c, SESSION_COOKIE);
  if (!cookie) return null;
  const session = await resolveSessionCookie(getRequestDb(c), cookie);
  if (!session) return null;
  return {
    via: "session",
    user: session.user,
    sessionId: session.sessionId,
    actor: { userId: session.user.id, organizationId: session.organizationId, client: WEB_CLIENT },
  };
}

function guard(allowToken: boolean) {
  return createMiddleware<AuthEnv>(async (c, next) => {
    const auth = await authenticate(c);
    if (!auth || (!allowToken && auth.via !== "session")) return unauthorized(c);
    if (auth.via === "session" && !SAFE_METHODS.has(c.req.method) && !isSameOrigin(c)) {
      return crossOrigin(c);
    }
    c.set("actor", auth.actor);
    c.set("authUser", auth.user);
    if (auth.sessionId) c.set("sessionId", auth.sessionId);
    await next();
  });
}

/** Bearer token or session cookie. Cookie-authenticated writes must be same-origin. */
export const requireActor = guard(true);

/** Session cookie only (web-only routes). Writes must be same-origin. */
export const requireSession = guard(false);
