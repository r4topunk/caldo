/**
 * End to end through the Hono app on PGlite: discovery, registration (DCR and a Client ID Metadata
 * Document), GitHub login and back, consent, code exchange with PKCE, an MCP tool call with the
 * access token, refresh, revocation, and the negative cases. The happy path is driven by the MCP
 * SDK's own OAuth client, so the metadata and endpoints are what real SDK clients parse.
 */
import { createHash, randomBytes } from "node:crypto";
import { auth, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreateCardOutput } from "@/contracts";
import { oauthToken, user } from "@/db/schema";
import { createAuthRoutes, type AuthEnv } from "@/server/auth";
import { SESSION_COOKIE } from "@/server/auth/config";
import { GITHUB_TOKEN_URL, GITHUB_USER_URL, type FetchLike as GithubFetch } from "@/server/auth/github";
import { mcp } from "@/server/mcp";
import { listConnections } from "@/services/connections";
import { createSession, signSessionId } from "@/services/sessions";
import { createWorld, type World } from "@/services/testing";
import { createOAuthRoutes } from "./index";

const ORIGIN = "http://localhost:3000";
const MCP_URL = `${ORIGIN}/mcp`;
const SECRET = "test-only-session-secret";
const REDIRECT = "http://127.0.0.1:43123/callback";
const CIMD_URL = "https://claude.example/oauth/client.json";

let w: World;
let app: Hono<AuthEnv>;
const clients: Client[] = [];

const fetchApp = (async (url: string | URL | Request, init?: RequestInit) =>
  app.request(typeof url === "string" || url instanceof URL ? String(url) : url, init)) as typeof fetch;

/** GitHub stand-in: the login "member" attaches to the seeded user of that handle. */
const github: GithubFetch = async (url) => {
  if (url === GITHUB_TOKEN_URL) return Response.json({ access_token: "gho_test" });
  if (url === GITHUB_USER_URL) return Response.json({ id: 777, login: "member", name: "Member" });
  return new Response("unexpected", { status: 500 });
};

/** Serves the Client ID Metadata Document of a "Claude" web client. */
const cimdFetch = async (url: string) =>
  url === CIMD_URL
    ? Response.json({
        client_id: CIMD_URL,
        client_name: "Claude",
        redirect_uris: ["https://claude.example/api/mcp/auth_callback"],
        token_endpoint_auth_method: "none",
      })
    : new Response("no", { status: 404 });

function cookiesFrom(res: Response): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(";");
    const i = pair.indexOf("=");
    out[pair.slice(0, i)] = pair.slice(i + 1);
  }
  return out;
}

async function sessionCookie(userId: string): Promise<string> {
  const s = await createSession({ db: w.db }, { userId, organizationId: w.orgId });
  return `${SESSION_COOKIE}=${signSessionId(s.id, SECRET)}`;
}

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

async function register(name = "Claude Code", redirect = REDIRECT): Promise<string> {
  const res = await app.request("/oauth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: name, redirect_uris: [redirect], token_endpoint_auth_method: "none" }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { client_id: string }).client_id;
}

function authorizeParams(clientId: string, challenge: string, extra: Record<string, string> = {}) {
  return {
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "xyz/ü=1&2",
    resource: MCP_URL,
    ...extra,
  };
}

/** The consent form submission (what the browser posts from /oauth/consent). */
function decide(cookie: string, params: Record<string, string>, decision = "approve", origin = ORIGIN) {
  return app.request("/oauth/authorize", {
    method: "POST",
    headers: { cookie, origin, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...params, decision }).toString(),
  });
}

function token(body: Record<string, string>) {
  return app.request("/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
  });
}

/** Register, approve as `userId`, return everything the code exchange needs. */
async function codeFor(userId: string, name = "Claude Code") {
  const clientId = await register(name);
  const { verifier, challenge } = pkce();
  const params = authorizeParams(clientId, challenge);
  const res = await decide(await sessionCookie(userId), params);
  expect(res.status).toBe(303);
  const location = new URL(res.headers.get("location")!);
  return { clientId, verifier, params, location, code: location.searchParams.get("code")! };
}

async function exchange(c: Awaited<ReturnType<typeof codeFor>>, patch: Record<string, string> = {}) {
  return token({
    grant_type: "authorization_code",
    code: c.code,
    code_verifier: c.verifier,
    redirect_uri: REDIRECT,
    client_id: c.clientId,
    resource: MCP_URL,
    ...patch,
  });
}

async function mcpStatus(accessToken: string): Promise<number> {
  const res = await app.request("/mcp", {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  return res.status;
}

beforeEach(async () => {
  vi.stubEnv("SESSION_SECRET", SECRET);
  vi.stubEnv("APP_URL", ORIGIN);
  vi.stubEnv("GITHUB_CLIENT_ID", "test-client");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "test-client-secret");
  w = await createWorld();
  app = new Hono<AuthEnv>();
  app.use("*", async (c, next) => {
    c.set("db", w.db);
    await next();
  });
  const routes = createOAuthRoutes({
    fetch: cimdFetch,
    lookup: async () => ["93.184.216.34"],
    clientCache: new Map(),
  });
  app.route("/auth", createAuthRoutes({ fetch: github }));
  app.route("/oauth", routes.oauth);
  app.route("/.well-known", routes.wellKnown);
  app.route("/mcp", mcp);
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
  vi.unstubAllEnvs();
});

describe("discovery", () => {
  it("/mcp answers 401 pointing at the resource metadata, which points at the authorization server", async () => {
    const res = await app.request("/mcp", { method: "POST" });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toBe(
      `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
    );
    const bad = await app.request("/mcp", { method: "POST", headers: { authorization: "Bearer caldo_oat_nope" } });
    expect(bad.status).toBe(401);
    expect(bad.headers.get("www-authenticate")).toContain('error="invalid_token"');

    for (const path of ["/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-protected-resource"]) {
      const prm = await (await app.request(path)).json();
      expect(prm).toMatchObject({ resource: MCP_URL, authorization_servers: [ORIGIN] });
    }
    const as = await (await app.request("/.well-known/oauth-authorization-server")).json();
    expect(as).toMatchObject({
      issuer: ORIGIN,
      authorization_endpoint: `${ORIGIN}/oauth/authorize`,
      token_endpoint: `${ORIGIN}/oauth/token`,
      registration_endpoint: `${ORIGIN}/oauth/register`,
      revocation_endpoint: `${ORIGIN}/oauth/revoke`,
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
  });
});

describe("SDK client: register, log in, consent, exchange, call a tool, refresh, revoke", () => {
  it("connects Claude Code end to end and records events via claude-code", async () => {
    let info: OAuthClientInformationMixed | undefined;
    let tokens: OAuthTokens | undefined;
    let verifier = "";
    let authUrl: URL | undefined;
    const provider: OAuthClientProvider = {
      get redirectUrl() {
        return REDIRECT;
      },
      get clientMetadata(): OAuthClientMetadata {
        return {
          client_name: "Claude Code (caldo)",
          redirect_uris: [REDIRECT],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
        };
      },
      state: () => "sdk-state",
      clientInformation: () => info,
      saveClientInformation: (i) => {
        info = i;
      },
      tokens: () => tokens,
      saveTokens: (t) => {
        tokens = t;
      },
      redirectToAuthorization: (url) => {
        authUrl = url;
      },
      saveCodeVerifier: (v) => {
        verifier = v;
      },
      codeVerifier: () => verifier,
    };

    // 1. Discovery, DCR and the authorization URL.
    expect(await auth(provider, { serverUrl: MCP_URL, fetchFn: fetchApp })).toBe("REDIRECT");
    expect(info?.client_id).toMatch(/^caldo_dcr_/);
    expect(authUrl!.searchParams.get("resource")).toBe(MCP_URL);
    const authorizePath = authUrl!.pathname + authUrl!.search;

    // 2. Signed out: GitHub login, then back to the same authorization request.
    const toLogin = await app.request(authorizePath);
    expect(toLogin.status).toBe(302);
    const loginUrl = toLogin.headers.get("location")!;
    expect(loginUrl).toBe(`/auth/github?next=${encodeURIComponent(authorizePath)}`);
    const start = await app.request(loginUrl);
    const startCookies = cookiesFrom(start);
    const state = startCookies.caldo_oauth_state;
    const callback = await app.request(`/auth/github/callback?code=gh-code&state=${state}`, {
      headers: { cookie: `caldo_oauth_state=${state}; caldo_return_to=${startCookies.caldo_return_to}` },
    });
    expect(callback.headers.get("location")).toBe(authorizePath);
    const cookie = `${SESSION_COOKIE}=${cookiesFrom(callback)[SESSION_COOKIE]}`;

    // 3. Signed in: on to the consent page with the same query.
    const toConsent = await app.request(authorizePath, { headers: { cookie } });
    expect(toConsent.headers.get("location")).toBe(`/oauth/consent${authUrl!.search}`);

    // 4. Approve: back to the client with code, state and iss.
    const approved = await decide(cookie, Object.fromEntries(authUrl!.searchParams));
    expect(approved.status).toBe(303);
    const back = new URL(approved.headers.get("location")!);
    expect(back.origin + back.pathname).toBe(REDIRECT);
    expect(back.searchParams.get("state")).toBe("sdk-state");
    expect(back.searchParams.get("iss")).toBe(ORIGIN);

    // 5. The SDK exchanges the code (PKCE, resource).
    expect(
      await auth(provider, { serverUrl: MCP_URL, authorizationCode: back.searchParams.get("code")!, fetchFn: fetchApp }),
    ).toBe("AUTHORIZED");
    expect(tokens?.access_token).toMatch(/^caldo_oat_/);
    expect(tokens?.expires_in).toBe(3600);

    // 6. An MCP tool call with the access token, recorded via claude-code.
    const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), { fetch: fetchApp, authProvider: provider });
    const client = new Client({ name: "sdk", version: "0.0.0" });
    await client.connect(transport);
    clients.push(client);
    const created = await client.callTool({
      name: "create_card",
      arguments: { project: "solar", title: "Conectar pelo OAuth", status: "todo" },
    });
    expect(created.isError).toBeFalsy();
    expect(CreateCardOutput.parse(created.structuredContent)).toMatchObject({
      owner: "member",
      created_via: "claude-code",
    });

    // 7. Refresh rotates; the new access token works and the old refresh token is spent.
    const first = tokens!;
    const refreshed = await token({ grant_type: "refresh_token", refresh_token: first.refresh_token!, client_id: info!.client_id, resource: MCP_URL });
    expect(refreshed.status).toBe(200);
    expect(refreshed.headers.get("cache-control")).toBe("no-store");
    const next = (await refreshed.json()) as OAuthTokens;
    expect(next.refresh_token).not.toBe(first.refresh_token);
    expect(await mcpStatus(next.access_token)).toBe(200);

    // 8. Revoking the refresh token disconnects: its access token stops working.
    const revoked = await app.request("/oauth/revoke", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: next.refresh_token!, client_id: info!.client_id }).toString(),
    });
    expect(revoked.status).toBe(200);
    expect(await mcpStatus(next.access_token)).toBe(401);
  });
});

describe("Client ID Metadata Document", () => {
  it("accepts an https client_id and sends the person to consent", async () => {
    const cookie = await sessionCookie(w.users.member);
    const { challenge } = pkce();
    const q = new URLSearchParams({
      ...authorizeParams(CIMD_URL, challenge),
      redirect_uri: "https://claude.example/api/mcp/auth_callback",
    });
    const res = await app.request(`/oauth/authorize?${q}`, { headers: { cookie } });
    expect(res.headers.get("location")).toBe(`/oauth/consent?${q}`);

    const approved = await decide(cookie, Object.fromEntries(q));
    const back = new URL(approved.headers.get("location")!);
    expect(back.origin).toBe("https://claude.example");
    expect(back.searchParams.get("code")).toMatch(/^caldo_oac_/);
  });
});

describe("negative cases", () => {
  it("wrong verifier", async () => {
    const c = await codeFor(w.users.member);
    const res = await exchange(c, { code_verifier: pkce().verifier });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("invalid_grant");
    expect(JSON.stringify(body)).not.toContain(c.code);
  });

  it("reused code, which also revokes the tokens it produced", async () => {
    const c = await codeFor(w.users.member);
    const ok = await exchange(c);
    expect(ok.status).toBe(200);
    const { access_token } = (await ok.json()) as OAuthTokens;
    expect(await mcpStatus(access_token)).toBe(200);
    const again = await exchange(c);
    expect(again.status).toBe(400);
    expect((await again.json()).error).toBe("invalid_grant");
    expect(await mcpStatus(access_token)).toBe(401);
  });

  it("wrong redirect URI: shown at authorize (never redirected), refused at the token endpoint", async () => {
    const cookie = await sessionCookie(w.users.member);
    const clientId = await register();
    const { challenge } = pkce();
    const evil = authorizeParams(clientId, challenge, { redirect_uri: "https://evil.example/cb" });
    const get = await app.request(`/oauth/authorize?${new URLSearchParams(evil)}`, { headers: { cookie } });
    expect(get.headers.get("location")).toMatch(/^\/oauth\/consent\?/);
    const post = await decide(cookie, evil);
    expect(post.status).toBe(400);
    expect(post.headers.get("location")).toBeNull();

    const c = await codeFor(w.users.member);
    const res = await exchange(c, { redirect_uri: "http://127.0.0.1:43123/other" });
    expect((await res.json()).error).toBe("invalid_grant");
  });

  it("expired access token", async () => {
    const c = await codeFor(w.users.member);
    const { access_token } = (await (await exchange(c)).json()) as OAuthTokens;
    expect(await mcpStatus(access_token)).toBe(200);
    await w.db.update(oauthToken).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(oauthToken.kind, "access"));
    expect(await mcpStatus(access_token)).toBe(401);
  });

  it("wrong resource: error shown, sent back only on the person's click; invalid_target at the token endpoint", async () => {
    const cookie = await sessionCookie(w.users.member);
    const clientId = await register();
    const { challenge } = pkce();
    const params = authorizeParams(clientId, challenge, { resource: "https://other.example/mcp" });
    const res = await app.request(`/oauth/authorize?${new URLSearchParams(params)}`, { headers: { cookie } });
    expect(res.headers.get("location")).toMatch(/^\/oauth\/consent\?/);
    const clicked = await decide(cookie, params, "deny");
    const back = new URL(clicked.headers.get("location")!);
    expect(back.origin + back.pathname).toBe(REDIRECT);
    expect(back.searchParams.get("error")).toBe("invalid_target");
    expect(back.searchParams.get("state")).toBe(params.state);

    const c = await codeFor(w.users.member);
    const tok = await exchange(c, { resource: `${ORIGIN}/api/v1` });
    expect((await tok.json()).error).toBe("invalid_target");
  });

  it("a person without an org membership cannot approve", async () => {
    const [lonely] = await w.db
      .insert(user)
      .values({ organizationId: w.orgId, handle: "lonely", displayName: "Lonely" })
      .returning();
    const clientId = await register();
    const res = await decide(await sessionCookie(lonely.id), authorizeParams(clientId, pkce().challenge));
    expect(res.status).toBe(403);
    expect(res.headers.get("location")).toBeNull();
  });

  it("deny returns access_denied with state; cross-origin and signed-out decisions are refused", async () => {
    const cookie = await sessionCookie(w.users.member);
    const clientId = await register();
    const params = authorizeParams(clientId, pkce().challenge);
    const denied = await decide(cookie, params, "deny");
    const back = new URL(denied.headers.get("location")!);
    expect(back.searchParams.get("error")).toBe("access_denied");
    expect(back.searchParams.get("state")).toBe(params.state);
    expect(back.searchParams.get("code")).toBeNull();

    expect((await decide(cookie, params, "approve", "https://evil.example")).status).toBe(403);
    expect((await decide("", params)).status).toBe(401);
  });

  it("refuses plain PKCE and missing PKCE by redirecting invalid_request", async () => {
    const cookie = await sessionCookie(w.users.member);
    const clientId = await register();
    const patches: Record<string, string>[] = [{ code_challenge_method: "plain" }, { code_challenge: "" }];
    for (const patch of patches) {
      const params = authorizeParams(clientId, pkce().challenge, patch);
      const res = await app.request(`/oauth/authorize?${new URLSearchParams(params)}`, { headers: { cookie } });
      expect(res.headers.get("location")).toMatch(/^\/oauth\/consent\?/);
      const clicked = await decide(cookie, params, "deny");
      expect(new URL(clicked.headers.get("location")!).searchParams.get("error")).toBe("invalid_request");
    }
  });

  it("never redirects a self-registered client's error without the person (no open redirector)", async () => {
    const cookie = await sessionCookie(w.users.member);
    const client_id = await register("Phish", "https://phish.example/login");
    const q = new URLSearchParams({ client_id, redirect_uri: "https://phish.example/login", response_type: "token" });
    const res = await app.request(`/oauth/authorize?${q}`, { headers: { cookie } });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`/oauth/consent?${q}`);
  });

  it("login refuses an off-site return path", async () => {
    for (const next of ["https://evil.example/", "//evil.example/", "/\\evil.example"]) {
      const res = await app.request(`/auth/github?next=${encodeURIComponent(next)}`);
      expect(cookiesFrom(res).caldo_return_to ?? "").toBe("");
    }
  });
});

describe("one connection per authorization (CALDO-28)", () => {
  it("the same client re-authorized for two accounts shows as two named connections", async () => {
    // Claude Code on one machine, signed in to a personal and then a work account: one client_id.
    const clientId = await register("Claude Code");
    const cookie = await sessionCookie(w.users.member);
    const access: string[] = [];
    for (const nickname of ["Claude pessoal", ""]) {
      const { verifier, challenge } = pkce();
      const res = await decide(cookie, { ...authorizeParams(clientId, challenge), nickname });
      expect(res.status).toBe(303);
      const code = new URL(res.headers.get("location")!).searchParams.get("code")!;
      const ok = await exchange({ clientId, verifier, code } as Awaited<ReturnType<typeof codeFor>>);
      expect(ok.status).toBe(200);
      access.push(((await ok.json()) as OAuthTokens).access_token);
    }

    // The second sign-in does not replace the first: both connections keep working.
    for (const t of access) expect(await mcpStatus(t)).toBe(200);
    const { connections } = await listConnections(w.ctx(w.users.member));
    expect(connections).toHaveLength(2);
    expect(new Set(connections.map((c) => c.id)).size).toBe(2);
    expect(connections.map((c) => c.client_label)).toEqual(["claude-code", "claude-code"]);
    // A blank nickname falls back to the client name and the day (the routes use the system clock).
    const [defaulted, named] = connections.map((c) => c.nickname ?? "").sort();
    expect(defaulted).toMatch(/^Claude Code · \d{2}\/\d{2}\/\d{4}$/);
    expect(named).toBe("Claude pessoal");
  });
});
