/**
 * MCP OAuth endpoints (app v3, A4). Caldo is the authorization server for its own /mcp resource.
 *
 * Mounted by app.ts:
 *   /.well-known/oauth-protected-resource[/mcp]   RFC 9728 metadata for /mcp
 *   /.well-known/oauth-authorization-server       RFC 8414 metadata
 *   GET  /oauth/authorize   signed out: GitHub login and back; then the consent page /oauth/consent
 *   POST /oauth/authorize   the consent form (session cookie, same origin): approve or deny
 *   POST /oauth/token       authorization_code + PKCE, refresh_token with rotation
 *   POST /oauth/register    dynamic client registration (RFC 7591)
 *   POST /oauth/revoke      RFC 7009
 *
 * Routes only parse input, call src/services/oauth.ts and format the RFC responses.
 * Codes and tokens never reach a log line or an error message.
 */
import { Hono, type Context } from "hono";
import { getCookie } from "hono/cookie";
import { cors } from "hono/cors";
import {
  AuthorizeParams,
  ConsentDecision,
  RevokeRequest,
  TokenRequest,
} from "@/contracts/oauth";
import { isCaldoError } from "@/domain/errors";
import { appOrigin, SESSION_COOKIE } from "@/server/auth/config";
import { getRequestDb, isSameOrigin, resolveSessionCookie, type AuthEnv } from "@/server/auth/middleware";
import {
  approveAuthorization,
  denyAuthorization,
  exchangeToken,
  isOAuthError,
  registerClient,
  revokeOAuthToken,
  validateAuthorizationRequest,
  type ClientCache,
  type FetchLike,
  type LookupHost,
  type OAuthDeps,
} from "@/services/oauth";
import { authorizationServerMetadata, protectedResourceMetadata } from "./metadata";

export { authorizationServerMetadata, protectedResourceMetadata, resourceMetadataUrl } from "./metadata";

export type OAuthRoutesDeps = {
  /** Fetch for Client ID Metadata Documents; tests pass a fake. */
  fetch?: FetchLike;
  lookup?: LookupHost;
  clientCache?: ClientCache;
};

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;

/** Flattens a form or query record to strings, dropping files and repeated values. */
function strings(record: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(record)) if (typeof v === "string") out[k] = v;
  return out;
}

function logFailure(event: string, error: unknown) {
  console.error(
    JSON.stringify({
      level: "error",
      event,
      error: error instanceof Error ? error.name : "unknown",
    }),
  );
}

export function createOAuthRoutes(deps: OAuthRoutesDeps = {}) {
  const serviceDeps = (c: Context): OAuthDeps => ({
    db: getRequestDb(c),
    issuer: appOrigin(),
    fetch: deps.fetch,
    lookup: deps.lookup,
    clientCache: deps.clientCache,
  });

  // ---------------------------------------------------------------- /.well-known

  const wellKnown = new Hono<AuthEnv>();
  wellKnown.use("*", cors({ origin: "*", allowMethods: ["GET", "OPTIONS"] }));
  const prm = (c: Context) => c.json(protectedResourceMetadata(appOrigin()));
  wellKnown.get("/oauth-protected-resource", prm);
  wellKnown.get("/oauth-protected-resource/mcp", prm);
  wellKnown.get("/oauth-authorization-server", (c) => c.json(authorizationServerMetadata(appOrigin())));

  // ---------------------------------------------------------------- /oauth

  const oauth = new Hono<AuthEnv>();
  for (const path of ["/token", "/register", "/revoke"]) {
    oauth.use(path, cors({ origin: "*", allowMethods: ["POST", "OPTIONS"] }));
  }

  async function sessionUserId(c: Context): Promise<string | null> {
    const cookie = getCookie(c, SESSION_COOKIE);
    if (!cookie) return null;
    const session = await resolveSessionCookie(getRequestDb(c), cookie);
    return session?.user.id ?? null;
  }

  oauth.get("/authorize", async (c) => {
    const search = new URL(c.req.url).search;
    if (!(await sessionUserId(c))) {
      const next = `/oauth/authorize${search}`;
      return c.redirect(`/auth/github?next=${encodeURIComponent(next)}`, 302);
    }
    // Every outcome goes to the consent page, errors included: clients register themselves, so
    // redirecting a protocol error straight to their redirect URI would make this an open
    // redirector (RFC 9700 §4.11.1). The page sends the error back only when the person clicks.
    return c.redirect(`/oauth/consent${search}`, 302);
  });

  oauth.post("/authorize", async (c) => {
    if (!isSameOrigin(c)) {
      return c.json({ code: "forbidden", message: "Request origin not allowed." }, 403);
    }
    const userId = await sessionUserId(c);
    if (!userId) {
      return c.json({ code: "forbidden", message: "Your session has expired. Sign in again and repeat the connection." }, 401);
    }
    const form = strings(await c.req.parseBody());
    const decision = ConsentDecision.safeParse(form.decision);
    if (!decision.success) {
      return c.json({ code: "invalid_value", message: "Choose approve or deny." }, 400);
    }
    const sd = serviceDeps(c);
    const outcome = await validateAuthorizationRequest(sd, AuthorizeParams.parse(form));
    if (!outcome.ok) {
      if ("redirect" in outcome) return c.redirect(outcome.redirect, 303);
      return c.json({ code: "invalid_value", message: outcome.message }, 400);
    }
    if (decision.data === "deny") return c.redirect(denyAuthorization(sd, outcome.request), 303);
    try {
      const location = await approveAuthorization(sd, {
        userId,
        request: outcome.request,
        nickname: form.nickname,
      });
      c.header("Cache-Control", "no-store");
      c.header("Referrer-Policy", "no-referrer");
      return c.redirect(location, 303);
    } catch (e) {
      if (isCaldoError(e)) return c.json(e.toJSON(), e.code === "forbidden" ? 403 : 400);
      throw e;
    }
  });

  oauth.post("/token", async (c) => {
    const form = strings(await c.req.parseBody().catch(() => ({})));
    // Public clients only; a client sending HTTP Basic still identifies itself by its username.
    const basic = /^Basic\s+(\S+)$/i.exec(c.req.header("authorization") ?? "");
    if (basic && !form.client_id) {
      const decoded = Buffer.from(basic[1], "base64").toString("utf8");
      const id = decoded.slice(0, Math.max(0, decoded.indexOf(":")));
      try {
        if (id) form.client_id = decodeURIComponent(id);
      } catch {
        // Malformed Basic credentials: the token request then fails on the missing client_id.
      }
    }
    try {
      const tokens = await exchangeToken(serviceDeps(c), TokenRequest.parse(form));
      return c.json(tokens, 200, NO_STORE);
    } catch (e) {
      if (isOAuthError(e)) return c.json(e.toJSON(), e.status as 400, NO_STORE);
      logFailure("oauth_token_failed", e);
      return c.json({ error: "server_error", error_description: "Internal error." }, 500, NO_STORE);
    }
  });

  oauth.post("/register", async (c) => {
    const body = await c.req.json().catch(() => null);
    try {
      return c.json(await registerClient(serviceDeps(c), body), 201, NO_STORE);
    } catch (e) {
      if (isOAuthError(e)) return c.json(e.toJSON(), e.status as 400, NO_STORE);
      logFailure("oauth_register_failed", e);
      return c.json({ error: "server_error", error_description: "Internal error." }, 500, NO_STORE);
    }
  });

  oauth.post("/revoke", async (c) => {
    const input = RevokeRequest.parse(strings(await c.req.parseBody().catch(() => ({}))));
    if (!input.token) {
      return c.json({ error: "invalid_request", error_description: "Missing parameter: token." }, 400);
    }
    await revokeOAuthToken(serviceDeps(c), { token: input.token, client_id: input.client_id });
    return c.body(null, 200);
  });

  return { oauth, wellKnown };
}

const production = createOAuthRoutes();
/** Production instances, mounted by app.ts at /oauth and /.well-known. */
export const oauth = production.oauth;
export const wellKnown = production.wellKnown;
