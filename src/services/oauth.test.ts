import { createHash, randomBytes } from "node:crypto";
import { createServer, type AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { oauthGrant, oauthToken, user } from "@/db/schema";
import { isCaldoError } from "@/domain/errors";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  approveAuthorization,
  CIMD_MAX_BYTES,
  clientLabelFromName,
  CODE_TTL_MS,
  exchangeToken,
  isAllowedRedirectUri,
  isPrivateAddress,
  matchesRedirectUri,
  OAuthError,
  pinnedFetch,
  registerClient,
  resolveClient,
  revokeOAuthToken,
  validateAuthorizationRequest,
  verifyAccessToken,
  type ClientCache,
  type FetchLike,
  type OAuthDeps,
} from "./oauth";
import { createWorld, type World } from "./testing";

const ISSUER = "https://caldo.example";
const RESOURCE = `${ISSUER}/mcp`;
const REDIRECT = "http://127.0.0.1:33418/callback";
const CIMD_URL = "https://client.example/oauth/metadata.json";

let w: World;
let cache: ClientCache;

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

function deps(extra: Partial<OAuthDeps> = {}): OAuthDeps {
  return {
    db: w.db,
    issuer: ISSUER,
    now: w.clock.t,
    clientCache: cache,
    lookup: async () => ["93.184.216.34"],
    ...extra,
  };
}

function metadataFetch(doc: unknown, init: ResponseInit = {}): { fn: FetchLike; calls: string[] } {
  const calls: string[] = [];
  const fn: FetchLike = async (url, req) => {
    calls.push(url);
    expect(req?.redirect).toBe("manual");
    return new Response(typeof doc === "string" ? doc : JSON.stringify(doc), {
      status: 200,
      headers: { "content-type": "application/json" },
      ...init,
    });
  };
  return { fn, calls };
}

async function errorOf(p: Promise<unknown>): Promise<OAuthError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof OAuthError) return e;
    throw e;
  }
  throw new Error("expected an OAuthError");
}

async function registered(name = "Claude Code") {
  return registerClient(deps(), { client_name: name, redirect_uris: [REDIRECT] });
}

/** Authorizes `userId` for a DCR client and returns the code plus what the exchange needs. */
async function authorize(userId: string, clientName = "Claude Code") {
  const client = await registered(clientName);
  const { verifier, challenge } = pkce();
  const outcome = await validateAuthorizationRequest(deps(), {
    response_type: "code",
    client_id: client.client_id,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "st-1",
    resource: RESOURCE,
  });
  if (!outcome.ok) throw new Error("authorization request should be valid");
  const location = new URL(await approveAuthorization(deps(), { userId, request: outcome.request }));
  return { clientId: client.client_id, verifier, code: location.searchParams.get("code")!, location };
}

async function tokensFor(userId: string, clientName?: string) {
  const a = await authorize(userId, clientName);
  const tokens = await exchangeToken(deps(), {
    grant_type: "authorization_code",
    code: a.code,
    code_verifier: a.verifier,
    redirect_uri: REDIRECT,
    client_id: a.clientId,
    resource: RESOURCE,
  });
  return { ...a, tokens };
}

beforeEach(async () => {
  w = await createWorld();
  cache = new Map();
});

describe("helpers", () => {
  it("normalizes client names to short labels", () => {
    expect(clientLabelFromName("ChatGPT")).toBe("chatgpt");
    expect(clientLabelFromName("OpenAI ChatGPT Connector")).toBe("chatgpt");
    expect(clientLabelFromName("Claude")).toBe("claude");
    expect(clientLabelFromName("claude-code (caldo)")).toBe("claude-code");
    expect(clientLabelFromName("Claude Code")).toBe("claude-code");
    expect(clientLabelFromName("Cursor")).toBe("cursor");
    expect(clientLabelFromName("Codex CLI")).toBe("codex");
    expect(clientLabelFromName("Ação Rápida MCP!")).toBe("acao-rapida-mcp");
    expect(clientLabelFromName("!!!")).toBe("agent");
    expect(clientLabelFromName("x".repeat(80))).toHaveLength(32);
  });

  it("accepts https, loopback http and app schemes as redirect URIs", () => {
    for (const ok of [
      "https://chatgpt.com/connector_platform_oauth_redirect",
      "http://localhost:5555/cb",
      "http://127.0.0.1/callback",
      "http://[::1]:8080/cb",
      "cursor://anysphere.cursor-mcp/oauth/callback",
    ]) {
      expect(isAllowedRedirectUri(ok), ok).toBe(true);
    }
    for (const bad of [
      "http://evil.example/cb",
      "javascript:alert(1)",
      "data:text/html,hi",
      "file:///etc/passwd",
      "https://a.example/cb#frag",
      "https://user:pw@a.example/cb",
      "not a url",
    ]) {
      expect(isAllowedRedirectUri(bad), bad).toBe(false);
    }
  });

  it("matches redirect URIs exactly, ignoring only the loopback port", () => {
    const reg = ["http://127.0.0.1/callback", "https://app.example/cb"];
    expect(matchesRedirectUri(reg, "https://app.example/cb")).toBe(true);
    expect(matchesRedirectUri(reg, "http://127.0.0.1:61234/callback")).toBe(true);
    expect(matchesRedirectUri(reg, "https://app.example/cb/")).toBe(false);
    expect(matchesRedirectUri(reg, "https://app.example/cb?x=1")).toBe(false);
    expect(matchesRedirectUri(reg, "http://127.0.0.1:61234/other")).toBe(false);
    expect(matchesRedirectUri(reg, "http://localhost:61234/callback")).toBe(false);
  });
});

describe("registerClient (RFC 7591)", () => {
  it("registers a public client and resolves it by client_id", async () => {
    const out = await registerClient(deps(), {
      client_name: "Claude Code",
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: "client_secret_basic",
      grant_types: ["authorization_code", "refresh_token"],
    });
    expect(out.client_id).toMatch(/^caldo_dcr_/);
    expect(out.token_endpoint_auth_method).toBe("none");
    expect(out).not.toHaveProperty("client_secret");
    expect(await resolveClient(deps(), out.client_id)).toMatchObject({
      clientName: "Claude Code",
      redirectUris: [REDIRECT],
      kind: "registered",
    });
  });

  it("refuses bad redirect URIs, grant types and bodies", async () => {
    const cases: [unknown, string][] = [
      [{ redirect_uris: ["http://evil.example/cb"] }, "invalid_redirect_uri"],
      [{ redirect_uris: [] }, "invalid_redirect_uri"],
      [null, "invalid_client_metadata"],
      [{ redirect_uris: [REDIRECT], grant_types: ["client_credentials"] }, "invalid_client_metadata"],
      [{ redirect_uris: [REDIRECT], response_types: ["token"] }, "invalid_client_metadata"],
    ];
    for (const [body, code] of cases) {
      expect((await errorOf(registerClient(deps(), body))).error).toBe(code);
    }
  });

  it("does not resolve unknown client ids", async () => {
    expect((await errorOf(resolveClient(deps(), "caldo_dcr_nope"))).error).toBe("invalid_client");
    expect((await errorOf(resolveClient(deps(), "whatever"))).error).toBe("invalid_client");
  });
});

describe("Client ID Metadata Documents", () => {
  const doc = { client_id: CIMD_URL, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"] };

  it("fetches, validates and caches the document", async () => {
    const f = metadataFetch(doc);
    const client = await resolveClient(deps({ fetch: f.fn }), CIMD_URL);
    expect(client).toMatchObject({ clientName: "Claude", kind: "metadata_document" });
    await resolveClient(deps({ fetch: f.fn }), CIMD_URL);
    expect(f.calls).toEqual([CIMD_URL]);
  });

  it("refuses unsafe URLs before fetching", async () => {
    const f = metadataFetch(doc);
    for (const id of [
      "https://client.example",
      "https://client.example/",
      "https://127.0.0.1/meta.json",
      "https://localhost/meta.json",
      "https://client.example/a/../meta.json#x",
    ]) {
      expect((await errorOf(resolveClient(deps({ fetch: f.fn }), id))).error, id).toBe("invalid_client");
    }
    const priv = deps({ fetch: f.fn, lookup: async () => ["10.0.0.5"] });
    expect((await errorOf(resolveClient(priv, CIMD_URL))).error).toBe("invalid_client");
    const mapped = deps({ fetch: f.fn, lookup: async () => ["::ffff:127.0.0.1"] });
    expect((await errorOf(resolveClient(mapped, CIMD_URL))).error).toBe("invalid_client");
    expect(f.calls).toEqual([]);
  });

  it("refuses documents that do not match, are too large, redirect or carry a secret", async () => {
    const bad: [unknown, ResponseInit?][] = [
      [{ ...doc, client_id: "https://other.example/meta.json" }],
      [{ ...doc, client_name: undefined }],
      [{ ...doc, redirect_uris: ["http://evil.example/cb"] }],
      [{ ...doc, client_secret: "s" }],
      [{ ...doc, token_endpoint_auth_method: "private_key_jwt" }],
      [{ ...doc, client_name: "x".repeat(CIMD_MAX_BYTES) }],
      ["not json"],
      [doc, { status: 302, headers: { location: "https://evil.example/" } }],
    ];
    for (const [body, init] of bad) {
      const f = metadataFetch(body, init);
      const err = await errorOf(resolveClient(deps({ fetch: f.fn, clientCache: new Map() }), CIMD_URL));
      expect(err.error).toBe("invalid_client");
    }
  });

  it("reports a fetch failure without details", async () => {
    const fn: FetchLike = async () => {
      throw new Error("timeout");
    };
    const err = await errorOf(resolveClient(deps({ fetch: fn }), CIMD_URL));
    expect(err.error).toBe("invalid_client");
    expect(err.message).not.toContain("timeout");
  });
});

describe("metadata document fetch: address checks and DNS pinning", () => {
  it.each([
    "10.0.0.5",
    "169.254.169.254",
    "::1",
    "::",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::127.0.0.1",
    "64:ff9b::a9fe:a9fe",
    "64:ff9b:1::a00:5",
    "2002:7f00:1::1",
    "2001:0:4136:e378:8000:63bf:3fff:fdd2",
    "fd00::1",
    "fe80::1",
    "fec0::1",
    "ff02::1",
  ])("%s is not public", (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each(["93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946", "::ffff:93.184.216.34"])(
    "%s is public",
    (address) => {
      expect(isPrivateAddress(address)).toBe(false);
    },
  );

  it("connects to the checked address, never resolving the host again", async () => {
    // A TCP listener on loopback stands in for the checked address; the host name does not exist in
    // DNS, so a second resolution would fail before any connection.
    let hello = "";
    const server = createServer((socket) => {
      socket.once("data", (chunk: Buffer) => {
        hello = chunk.toString("latin1");
        socket.destroy();
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;
    try {
      const out = await pinnedFetch("127.0.0.1")(`https://rebind.invalid:${port}/meta.json`, {
        signal: AbortSignal.timeout(2_000),
      }).catch((e: unknown) => e);
      expect(out).toBeInstanceOf(Error);
      expect(hello).toContain("rebind.invalid"); // TLS ClientHello with the URL host as SNI
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});

describe("validateAuthorizationRequest", () => {
  it("shows (never redirects) unknown clients and unregistered redirect URIs", async () => {
    const client = await registered();
    const { challenge } = pkce();
    const base = {
      response_type: "code",
      client_id: client.client_id,
      redirect_uri: REDIRECT,
      code_challenge: challenge,
      code_challenge_method: "S256",
    };
    for (const params of [
      { ...base, client_id: undefined },
      { ...base, client_id: "caldo_dcr_unknown" },
      { ...base, redirect_uri: undefined },
      { ...base, redirect_uri: "https://evil.example/cb" },
    ]) {
      const outcome = await validateAuthorizationRequest(deps(), params);
      expect(outcome.ok).toBe(false);
      expect(outcome).toHaveProperty("message");
    }
  });

  it("redirects other errors to the client with state untouched and iss", async () => {
    const client = await registered();
    const { challenge } = pkce();
    const state = "a b&c=d/é";
    const base = {
      response_type: "code",
      client_id: client.client_id,
      redirect_uri: REDIRECT,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state,
    };
    const cases: [object, string][] = [
      [{ response_type: "token" }, "unsupported_response_type"],
      [{ code_challenge_method: "plain" }, "invalid_request"],
      [{ code_challenge: undefined }, "invalid_request"],
      [{ code_challenge: "short" }, "invalid_request"],
      [{ resource: "https://other.example/mcp" }, "invalid_target"],
      [{ resource: `${ISSUER}/api/v1` }, "invalid_target"],
    ];
    for (const [patch, code] of cases) {
      const outcome = await validateAuthorizationRequest(deps(), { ...base, ...patch });
      if (outcome.ok || !("redirect" in outcome)) throw new Error(`expected a redirect for ${code}`);
      const url = new URL(outcome.redirect);
      expect(url.origin + url.pathname).toBe(REDIRECT);
      expect(url.searchParams.get("error")).toBe(code);
      expect(url.searchParams.get("state")).toBe(state);
      expect(url.searchParams.get("iss")).toBe(ISSUER);
    }
  });

  it("accepts the resource with a trailing slash or upper-case host", async () => {
    const client = await registered();
    const { challenge } = pkce();
    for (const resource of [undefined, RESOURCE, `${RESOURCE}/`, "HTTPS://CALDO.EXAMPLE/mcp"]) {
      const outcome = await validateAuthorizationRequest(deps(), {
        response_type: "code",
        client_id: client.client_id,
        redirect_uri: REDIRECT,
        code_challenge: challenge,
        code_challenge_method: "S256",
        resource,
      });
      expect(outcome.ok, String(resource)).toBe(true);
      if (outcome.ok) expect(outcome.request.resource).toBe(RESOURCE);
    }
  });
});

describe("approveAuthorization", () => {
  it("issues a code with state and iss for an org member", async () => {
    const a = await authorize(w.users.member);
    expect(a.code).toMatch(/^caldo_oac_/);
    expect(a.location.searchParams.get("state")).toBe("st-1");
    expect(a.location.searchParams.get("iss")).toBe(ISSUER);
  });

  it("refuses a person without an org membership", async () => {
    const [lonely] = await w.db
      .insert(user)
      .values({ organizationId: w.orgId, handle: "lonely", displayName: "Lonely" })
      .returning();
    try {
      await authorize(lonely.id);
      throw new Error("expected forbidden");
    } catch (e) {
      expect(isCaldoError(e) && e.code).toBe("forbidden");
    }
  });
});

describe("token endpoint", () => {
  it("exchanges a code once, with PKCE, for a one-hour access token and a refresh token", async () => {
    const { tokens } = await tokensFor(w.users.member, "ChatGPT");
    expect(tokens).toMatchObject({ token_type: "Bearer", expires_in: ACCESS_TOKEN_TTL_SECONDS });
    expect(tokens.access_token).toMatch(/^caldo_oat_/);
    expect(tokens.refresh_token).toMatch(/^caldo_ort_/);

    const stored = await w.db.select().from(oauthToken);
    expect(stored.map((t) => t.tokenHash)).not.toContain(tokens.access_token);
    const access = await verifyAccessToken(deps(), tokens.access_token);
    expect(access).toMatchObject({ userId: w.users.member, organizationId: w.orgId, clientLabel: "chatgpt" });
  });

  it("rejects a wrong verifier, client, redirect URI or resource, and burns the code", async () => {
    const cases: [object, string][] = [
      [{ code_verifier: pkce().verifier }, "invalid_grant"],
      [{ client_id: "caldo_dcr_other" }, "invalid_grant"],
      [{ redirect_uri: "http://127.0.0.1:1/other" }, "invalid_grant"],
      [{ resource: "https://other.example/mcp" }, "invalid_target"],
    ];
    for (const [patch, code] of cases) {
      const a = await authorize(w.users.member);
      const req = {
        grant_type: "authorization_code",
        code: a.code,
        code_verifier: a.verifier,
        redirect_uri: REDIRECT,
        client_id: a.clientId,
        ...patch,
      };
      expect((await errorOf(exchangeToken(deps(), req))).error).toBe(code);
      // A failed attempt still consumed the code.
      const retry = { ...req, ...{ code_verifier: a.verifier, client_id: a.clientId, redirect_uri: REDIRECT, resource: undefined } };
      expect((await errorOf(exchangeToken(deps(), retry))).error).toBe("invalid_grant");
    }
  });

  it("rejects an expired code", async () => {
    const a = await authorize(w.users.member);
    const later = new Date(w.clock.t.getTime() + CODE_TTL_MS + 1);
    const err = await errorOf(
      exchangeToken(deps({ now: later }), {
        grant_type: "authorization_code",
        code: a.code,
        code_verifier: a.verifier,
        redirect_uri: REDIRECT,
        client_id: a.clientId,
      }),
    );
    expect(err.error).toBe("invalid_grant");
  });

  it("a replayed code revokes the tokens it produced", async () => {
    const { tokens, ...a } = await tokensFor(w.users.member);
    const err = await errorOf(
      exchangeToken(deps(), {
        grant_type: "authorization_code",
        code: a.code,
        code_verifier: a.verifier,
        redirect_uri: REDIRECT,
        client_id: a.clientId,
      }),
    );
    expect(err.error).toBe("invalid_grant");
    expect(await verifyAccessToken(deps(), tokens.access_token)).toBeNull();
  });

  it("refuses the exchange when the person lost their membership", async () => {
    const a = await authorize(w.users.outsider);
    const { orgMember } = await import("@/db/schema");
    await w.db.delete(orgMember).where(eq(orgMember.userId, w.users.outsider));
    const err = await errorOf(
      exchangeToken(deps(), {
        grant_type: "authorization_code",
        code: a.code,
        code_verifier: a.verifier,
        redirect_uri: REDIRECT,
        client_id: a.clientId,
      }),
    );
    expect(err.error).toBe("invalid_grant");
  });

  it("rotates refresh tokens and disconnects on reuse", async () => {
    const { tokens, clientId } = await tokensFor(w.users.member);
    const next = await exchangeToken(deps(), {
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
      resource: RESOURCE,
    });
    expect(next.refresh_token).not.toBe(tokens.refresh_token);
    expect(await verifyAccessToken(deps(), next.access_token)).not.toBeNull();

    const reuse = await errorOf(
      exchangeToken(deps(), { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId }),
    );
    expect(reuse.error).toBe("invalid_grant");
    expect(await verifyAccessToken(deps(), next.access_token)).toBeNull();
    const [grant] = await w.db.select().from(oauthGrant);
    expect(grant.revokedAt).not.toBeNull();
  });

  it("refuses a refresh from another client, for another resource or after expiry", async () => {
    const { tokens, clientId } = await tokensFor(w.users.member);
    const wrongClient = await errorOf(
      exchangeToken(deps(), { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: "caldo_dcr_x" }),
    );
    expect(wrongClient.error).toBe("invalid_grant");
    const wrongResource = await errorOf(
      exchangeToken(deps(), {
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token,
        client_id: clientId,
        resource: "https://other.example/mcp",
      }),
    );
    expect(wrongResource.error).toBe("invalid_target");
    const far = new Date(w.clock.t.getTime() + 31 * 24 * 3600 * 1000);
    const expired = await errorOf(
      exchangeToken(deps({ now: far }), { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId }),
    );
    expect(expired.error).toBe("invalid_grant");
  });

  it("answers unsupported and missing grant types", async () => {
    expect((await errorOf(exchangeToken(deps(), { grant_type: "password" }))).error).toBe("unsupported_grant_type");
    expect((await errorOf(exchangeToken(deps(), {}))).error).toBe("invalid_request");
    expect(
      (await errorOf(exchangeToken(deps(), { grant_type: "authorization_code", code: "x" }))).error,
    ).toBe("invalid_request");
  });
});

describe("verifyAccessToken", () => {
  it("refuses expired tokens, other resources and unknown prefixes", async () => {
    const { tokens } = await tokensFor(w.users.member);
    const later = new Date(w.clock.t.getTime() + ACCESS_TOKEN_TTL_SECONDS * 1000 + 1);
    expect(await verifyAccessToken(deps({ now: later }), tokens.access_token)).toBeNull();
    expect(await verifyAccessToken(deps({ issuer: "https://other.example" }), tokens.access_token)).toBeNull();
    expect(await verifyAccessToken(deps(), tokens.refresh_token)).toBeNull();
    expect(await verifyAccessToken(deps(), "caldo_pat_x")).toBeNull();
  });

  it("records the connection's last use at most once a minute", async () => {
    const { tokens } = await tokensFor(w.users.member);
    await verifyAccessToken(deps(), tokens.access_token);
    const [first] = await w.db.select().from(oauthGrant);
    expect(first.lastUsedAt?.toISOString()).toBe(w.clock.t.toISOString());
    await verifyAccessToken(deps({ now: new Date(w.clock.t.getTime() + 30_000) }), tokens.access_token);
    const [second] = await w.db.select().from(oauthGrant);
    expect(second.lastUsedAt?.toISOString()).toBe(w.clock.t.toISOString());
  });
});

describe("revokeOAuthToken (RFC 7009)", () => {
  it("revoking an access token ends only that token", async () => {
    const { tokens, clientId } = await tokensFor(w.users.member);
    await revokeOAuthToken(deps(), { token: tokens.access_token, client_id: clientId });
    expect(await verifyAccessToken(deps(), tokens.access_token)).toBeNull();
    const refreshed = await exchangeToken(deps(), {
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
    });
    expect(await verifyAccessToken(deps(), refreshed.access_token)).not.toBeNull();
  });

  it("revoking a refresh token ends the connection; other clients and unknown tokens are ignored", async () => {
    const { tokens, clientId } = await tokensFor(w.users.member);
    await revokeOAuthToken(deps(), { token: "caldo_ort_unknown" });
    await revokeOAuthToken(deps(), { token: tokens.refresh_token, client_id: "caldo_dcr_other" });
    expect(await verifyAccessToken(deps(), tokens.access_token)).not.toBeNull();
    await revokeOAuthToken(deps(), { token: tokens.refresh_token, client_id: clientId });
    expect(await verifyAccessToken(deps(), tokens.access_token)).toBeNull();
    const [grant] = await w.db.select().from(oauthGrant);
    expect(grant.revokedAt).not.toBeNull();
  });
});
