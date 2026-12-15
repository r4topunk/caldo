/**
 * Web login routes, mounted at /auth: GitHub OAuth and logout.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createSession, revokeSession, SESSION_TTL_MS, signSessionId, verifySignedSessionId } from "@/services/sessions";
import { LOCALE_COOKIE, LOCALE_MAX_AGE, parseLocale } from "@/i18n/locale";
import { ensurePersonalProject, findOrCreateGithubUser, resolveUserOrganizationId } from "@/services/users";
import {
  AFTER_LOGIN_PATH,
  githubOAuthConfig,
  secureCookies,
  SESSION_COOKIE,
  sessionSecret,
  STATE_COOKIE,
  STATE_TTL_SECONDS,
} from "./config";
import { authorizeUrl, exchangeCode, fetchGithubUser, GithubAuthError, type FetchLike } from "./github";
import { getRequestDb, isSameOrigin, type AuthEnv } from "./middleware";

export type AuthRoutesDeps = {
  /** GitHub HTTP client; tests pass a fake. */
  fetch?: FetchLike;
};

/** Cookie that carries where to land after login (`?next=` on /auth/github), for example /oauth/authorize. */
const RETURN_COOKIE = "caldo_return_to";

/** A same-origin path to return to after login, or null. Refuses absolute and protocol-relative URLs. */
export function safeNextPath(value: string | undefined | null): string | null {
  if (!value || value.length > 4096) return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return null;
  return value;
}

function sameString(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function createAuthRoutes(deps: AuthRoutesDeps = {}) {
  const fetchFn: FetchLike = deps.fetch ?? ((input, init) => fetch(input, init));
  const routes = new Hono<AuthEnv>();

  routes.get("/github", (c) => {
    const { clientId, redirectUri } = githubOAuthConfig();
    const state = randomBytes(32).toString("base64url");
    setCookie(c, STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: "Lax",
      secure: secureCookies(),
      path: "/auth",
      maxAge: STATE_TTL_SECONDS,
    });
    const next = safeNextPath(c.req.query("next"));
    if (next) {
      setCookie(c, RETURN_COOKIE, next, {
        httpOnly: true,
        sameSite: "Lax",
        secure: secureCookies(),
        path: "/auth",
        maxAge: STATE_TTL_SECONDS,
      });
    } else {
      deleteCookie(c, RETURN_COOKIE, { path: "/auth", secure: secureCookies() });
    }
    return c.redirect(authorizeUrl({ clientId, redirectUri, state }), 302);
  });

  routes.get("/github/callback", async (c) => {
    const code = c.req.query("code");
    const state = c.req.query("state");
    const expected = getCookie(c, STATE_COOKIE);
    deleteCookie(c, STATE_COOKIE, { path: "/auth", secure: secureCookies() });
    const returnTo = safeNextPath(getCookie(c, RETURN_COOKIE));
    deleteCookie(c, RETURN_COOKIE, { path: "/auth", secure: secureCookies() });
    if (!code || !state || !expected || !sameString(state, expected)) {
      return c.json(
        { code: "invalid_value", message: "Invalid or expired sign-in. Try signing in again." },
        400,
      );
    }

    const config = githubOAuthConfig();
    let profile;
    try {
      const accessToken = await exchangeCode(fetchFn, { ...config, code });
      profile = await fetchGithubUser(fetchFn, accessToken);
    } catch (err) {
      if (!(err instanceof GithubAuthError)) throw err;
      console.error(JSON.stringify({ level: "warn", event: "github_oauth_failed", reason: err.message }));
      return c.json(
        { code: "invalid_value", message: "Could not sign in with GitHub. Try again." },
        502,
      );
    }

    const db = getRequestDb(c);
    const { user } = await findOrCreateGithubUser(db, profile);
    await ensurePersonalProject(db, user);
    const session = await createSession(
      { db },
      { userId: user.id, organizationId: await resolveUserOrganizationId(db, user) },
    );
    setCookie(c, SESSION_COOKIE, signSessionId(session.id, sessionSecret()), {
      httpOnly: true,
      sameSite: "Lax",
      secure: secureCookies(),
      path: "/",
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
    });
    // Mirror of the stored UI language, read by the browser for loading and error states.
    setCookie(c, LOCALE_COOKIE, parseLocale(user.locale), {
      sameSite: "Lax",
      secure: secureCookies(),
      path: "/",
      maxAge: LOCALE_MAX_AGE,
    });
    return c.redirect(returnTo ?? AFTER_LOGIN_PATH, 302);
  });

  routes.post("/logout", async (c) => {
    if (!isSameOrigin(c)) {
      return c.json({ code: "forbidden", message: "Request origin not allowed." }, 403);
    }
    const cookie = getCookie(c, SESSION_COOKIE);
    if (cookie) {
      const id = verifySignedSessionId(cookie, sessionSecret());
      if (id) await revokeSession({ db: getRequestDb(c) }, id);
    }
    deleteCookie(c, SESSION_COOKIE, { path: "/", secure: secureCookies() });
    return c.redirect("/", 303);
  });

  return routes;
}

/** Production instance, mounted at /auth by app.ts. */
export const auth = createAuthRoutes();
