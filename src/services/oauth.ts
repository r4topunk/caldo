/**
 * MCP OAuth authorization server (app v3, A4; option O1(a): our own server on the existing session
 * and database). Caldo issues tokens only for its own MCP resource, `${issuer}/mcp`.
 *
 * - Clients: Client ID Metadata Documents (https URL as client_id, fetched on demand) or dynamic
 *   client registration (RFC 7591). Public clients only: no secrets, PKCE S256 required.
 * - Redirect URIs match exactly, except the port of a loopback http URI (OAuth 2.1 §2.3.1, RFC 8252 §7.3).
 * - Codes, access and refresh tokens are opaque and stored as SHA-256 hashes. Codes are single use;
 *   refresh tokens rotate, and presenting a rotated one revokes the whole grant.
 *
 * Protocol errors are `OAuthError` (RFC 6749 §5.2 codes, English descriptions), because the wire format
 * is fixed by the RFCs; the person-facing approve step throws the domain `CaldoError`.
 * Nothing here logs or returns a secret.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { Readable } from "node:stream";
import { and, asc, eq, isNull, sql, type SQL } from "drizzle-orm";
import {
  CONNECTION_NICKNAME_MAX,
  ClientIdMetadataDocument,
  ClientRegistrationRequest,
  OAUTH_ACCESS_PREFIX,
  OAUTH_CODE_PREFIX,
  OAUTH_DCR_CLIENT_PREFIX,
  OAUTH_REFRESH_PREFIX,
  type AuthorizeParams,
  type ClientRegistrationResponse,
  type TokenRequest,
  type TokenResponse,
} from "@/contracts/oauth";
import {
  oauthClient,
  oauthCode,
  oauthGrant,
  oauthToken,
  organization,
  orgMember,
  type OAuthGrant,
} from "@/db/schema";
import type { Db } from "@/db/types";
import { forbidden } from "@/domain/errors";

export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const CODE_TTL_MS = 5 * 60 * 1000;
/** `oauth_grant.last_used_at` is written at most once per this interval. */
export const GRANT_LAST_USED_RESOLUTION_MS = 60_000;

/** Client ID Metadata Document fetch limits. */
export const CIMD_TIMEOUT_MS = 5_000;
export const CIMD_MAX_BYTES = 5 * 1024;
export const CIMD_CACHE_TTL_MS = 10 * 60 * 1000;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
export type LookupHost = (hostname: string) => Promise<string[]>;
export type ClientCache = Map<string, { client: ResolvedClient; expiresAt: number }>;

export type OAuthDeps = {
  db: Db;
  /** Public origin of the app (APP_URL), e.g. `https://caldo.example`. */
  issuer: string;
  now?: Date;
  /** Fetch for Client ID Metadata Documents; tests pass a fake. */
  fetch?: FetchLike;
  /** DNS resolution used to refuse private addresses before fetching a metadata document. */
  lookup?: LookupHost;
  clientCache?: ClientCache;
};

export type OAuthErrorCode =
  | "invalid_request"
  | "invalid_client"
  | "invalid_grant"
  | "unauthorized_client"
  | "unsupported_grant_type"
  | "unsupported_response_type"
  | "invalid_target"
  | "invalid_redirect_uri"
  | "invalid_client_metadata"
  | "access_denied"
  | "server_error";

/** RFC 6749 §5.2 error. `toJSON()` is the token, registration and revocation error body. */
export class OAuthError extends Error {
  readonly error: OAuthErrorCode;
  readonly status: number;

  constructor(error: OAuthErrorCode, description: string, status?: number) {
    super(description);
    this.name = "OAuthError";
    this.error = error;
    this.status = status ?? (error === "invalid_client" ? 401 : error === "server_error" ? 500 : 400);
  }

  toJSON() {
    return { error: this.error, error_description: this.message };
  }
}

export function isOAuthError(value: unknown): value is OAuthError {
  return value instanceof OAuthError;
}

// ---------------------------------------------------------------- helpers

const nowOf = (deps: { now?: Date }) => deps.now ?? new Date();

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

function generate(prefix: string): string {
  return prefix + randomBytes(32).toString("base64url");
}

function sameString(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The canonical URI of Caldo's MCP server (RFC 8707 resource, RFC 9728 `resource`). */
export function mcpResource(issuer: string): string {
  return `${issuer}/mcp`;
}

/** Normalizes a resource indicator for comparison: lowercase scheme and host, no trailing slash. */
function normalizeResource(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.hash || url.search) return null;
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : "";
  return `${url.protocol}//${url.host}${path}`;
}

/** The resource the token is for: the requested one when it names /mcp, otherwise `invalid_target`. */
function checkResource(issuer: string, requested: string | undefined): string {
  const expected = mcpResource(issuer);
  if (requested === undefined || requested === "") return expected;
  if (normalizeResource(requested) !== normalizeResource(expected)) {
    throw new OAuthError("invalid_target", "This server only issues access for its own /mcp address.");
  }
  return expected;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const FORBIDDEN_SCHEMES = new Set([
  "javascript:",
  "data:",
  "file:",
  "vbscript:",
  "blob:",
  "about:",
  "ftp:",
  "ws:",
  "wss:",
]);

/**
 * A redirect URI a client may register: https, http on a loopback host, or a private-use scheme of a
 * native app (for example `cursor://…`). No fragment, no credentials, no script-like schemes.
 */
export function isAllowedRedirectUri(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash || value.includes("#") || url.username || url.password) return false;
  if (url.protocol === "https:") return url.hostname !== "";
  if (url.protocol === "http:") return LOOPBACK_HOSTS.has(url.hostname);
  if (FORBIDDEN_SCHEMES.has(url.protocol)) return false;
  return /^[a-z][a-z0-9+.-]*:$/.test(url.protocol);
}

/** Exact match, except that a loopback http URI may use any port (OAuth 2.1 §2.3.1). */
export function matchesRedirectUri(registered: readonly string[], requested: string): boolean {
  if (registered.includes(requested)) return true;
  let req: URL;
  try {
    req = new URL(requested);
  } catch {
    return false;
  }
  if (req.protocol !== "http:" || !LOOPBACK_HOSTS.has(req.hostname)) return false;
  return registered.some((r) => {
    let reg: URL;
    try {
      reg = new URL(r);
    } catch {
      return false;
    }
    if (reg.protocol !== "http:" || reg.hostname !== req.hostname) return false;
    reg.port = "";
    const withoutPort = new URL(req.href);
    withoutPort.port = "";
    return reg.href === withoutPort.href;
  });
}

/** Short slug recorded as the event client: chatgpt, claude, claude-code, cursor, codex or the name's slug. */
export function clientLabelFromName(name: string): string {
  const n = name.toLowerCase();
  if (/claude[\s_.-]*code/.test(n)) return "claude-code";
  if (/\bcodex\b/.test(n)) return "codex";
  if (/chatgpt|openai/.test(n)) return "chatgpt";
  if (/cursor/.test(n)) return "cursor";
  if (/claude/.test(n)) return "claude";
  const slug = n
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 32)
    .replace(/-+$/, "");
  return slug || "agent";
}

// ---------------------------------------------------------------- clients

export type ResolvedClient = {
  clientId: string;
  clientName: string;
  redirectUris: string[];
  /** How the client identified itself: a metadata document URL or a dynamic registration. */
  kind: "metadata_document" | "registered";
};

const defaultClientCache: ClientCache = new Map();

/** The eight 16-bit groups of an IPv6 address (with or without an embedded dotted IPv4), or null. */
function ipv6Groups(address: string): number[] | null {
  let s = address.toLowerCase().split("%")[0];
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(1).map(Number);
    s = s.slice(0, dotted.index) + ((a << 8) | b).toString(16) + ":" + ((c << 8) | d).toString(16);
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  const groups = [...head, ...Array<string>(Math.max(fill, 0)).fill("0"), ...tail].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff) ? groups : null;
}

export function isPrivateAddress(address: string): boolean {
  const v = isIP(address);
  if (v === 4) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  if (v === 6) {
    const g = ipv6Groups(address);
    if (!g) return true;
    const zeroUntil = (n: number) => g.slice(0, n).every((x) => x === 0);
    // IPv4-mapped (::ffff:a.b.c.d): judge the IPv4 address.
    if (zeroUntil(5) && g[5] === 0xffff) {
      return isPrivateAddress(`${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`);
    }
    return (
      zeroUntil(6) || // ::, ::1 and IPv4-compatible ::a.b.c.d
      (g[0] === 0x64 && g[1] === 0xff9b) || // NAT64 64:ff9b::/96 and 64:ff9b:1::/48
      g[0] === 0x2002 || // 6to4
      (g[0] === 0x2001 && g[1] === 0) || // Teredo
      (g[0] & 0xfe00) === 0xfc00 || // unique local fc00::/7
      (g[0] & 0xffc0) === 0xfe80 || // link-local fe80::/10
      (g[0] & 0xffc0) === 0xfec0 || // site-local fec0::/10
      (g[0] & 0xff00) === 0xff00 // multicast
    );
  }
  return true;
}

/**
 * GET over https that connects to `address` (already checked to be public) instead of resolving the
 * host again, so a DNS answer that changes between the check and the connection (rebinding) cannot
 * reach an internal address. TLS (SNI and certificate) and the Host header still use the URL's host.
 * No redirects are followed.
 */
export function pinnedFetch(address: string): FetchLike {
  const family = isIP(address);
  const lookup: LookupFunction = (_hostname, options, callback) => {
    if (options.all) callback(null, [{ address, family }]);
    else callback(null, address, family);
  };
  return (input, init) =>
    new Promise<Response>((resolve, reject) => {
      const req = httpsRequest(
        input,
        {
          method: "GET",
          lookup,
          headers: Object.fromEntries(new Headers(init?.headers).entries()),
          signal: init?.signal ?? undefined,
        },
        (res) => {
          const headers = new Headers();
          for (const [name, value] of Object.entries(res.headers)) {
            if (value === undefined) continue;
            for (const v of Array.isArray(value) ? value : [value]) headers.append(name, v);
          }
          const status = res.statusCode ?? 0;
          if (status < 200 || status > 599) {
            res.destroy();
            reject(new Error("unexpected status"));
            return;
          }
          const empty = status === 204 || status === 205 || status === 304;
          if (empty) res.resume();
          const body = empty ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>);
          resolve(new Response(body, { status, headers }));
        },
      );
      req.on("error", reject);
      req.end();
    });
}

const defaultLookup: LookupHost = async (hostname) =>
  (await dnsLookup(hostname, { all: true })).map((r) => r.address);

const badClient = (message: string) => new OAuthError("invalid_client", message);

/** Reads at most `max` bytes of the body; null when it is larger. */
async function readCapped(res: Response, max: number): Promise<string | null> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Fetches and validates a Client ID Metadata Document: https only, public addresses only, no
 * redirects, a short timeout and a size cap; `client_id` in the document must equal the URL.
 */
async function fetchMetadataDocument(deps: OAuthDeps, clientId: string): Promise<ResolvedClient> {
  let url: URL;
  try {
    url = new URL(clientId);
  } catch {
    throw badClient("client_id is not a valid address.");
  }
  const segments = url.pathname.split("/");
  if (
    url.protocol !== "https:" ||
    url.pathname === "/" ||
    url.hash ||
    url.username ||
    url.password ||
    segments.includes(".") ||
    segments.includes("..")
  ) {
    throw badClient("client_id must be an https address with a path.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) || host === "localhost" || host.endsWith(".localhost")) {
    throw badClient("client_id must use a public domain name.");
  }
  let addresses: string[];
  try {
    addresses = await (deps.lookup ?? defaultLookup)(host);
  } catch {
    throw badClient("Could not resolve the client_id domain.");
  }
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
    throw badClient("client_id points to a non-public address.");
  }

  // Connect only to the address that passed the check above (no second DNS resolution).
  const fetchFn = deps.fetch ?? pinnedFetch(addresses[0]);
  let res: Response;
  try {
    res = await fetchFn(url.href, {
      headers: { Accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(CIMD_TIMEOUT_MS),
    });
  } catch {
    throw badClient("Could not fetch the client metadata.");
  }
  if (res.status !== 200) throw badClient("The client metadata request did not succeed.");
  const text = await readCapped(res, CIMD_MAX_BYTES).catch(() => null);
  if (text === null) throw badClient("The client metadata is too large.");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw badClient("The client metadata is not valid JSON.");
  }
  const parsed = ClientIdMetadataDocument.safeParse(json);
  if (!parsed.success) throw badClient("The client metadata is incomplete.");
  const doc = parsed.data;
  if (doc.client_id !== clientId) throw badClient("The client_id in the metadata does not match the address.");
  if (doc.client_secret !== undefined) throw badClient("Client metadata must not carry a secret.");
  if (doc.token_endpoint_auth_method !== undefined && doc.token_endpoint_auth_method !== "none") {
    throw badClient("Only public clients (token_endpoint_auth_method none) are accepted.");
  }
  if (!doc.redirect_uris.every(isAllowedRedirectUri)) {
    throw badClient("The client metadata carries a redirect address that is not allowed.");
  }
  const client: ResolvedClient = {
    clientId,
    clientName: doc.client_name,
    redirectUris: doc.redirect_uris,
    kind: "metadata_document",
  };
  if (!/no-store/i.test(res.headers.get("cache-control") ?? "")) {
    (deps.clientCache ?? defaultClientCache).set(clientId, {
      client,
      expiresAt: nowOf(deps).getTime() + CIMD_CACHE_TTL_MS,
    });
  }
  return client;
}

/** The client behind a client_id, or `invalid_client`. */
export async function resolveClient(deps: OAuthDeps, clientId: string): Promise<ResolvedClient> {
  if (clientId.startsWith("https://")) {
    const cache = deps.clientCache ?? defaultClientCache;
    const hit = cache.get(clientId);
    if (hit && hit.expiresAt > nowOf(deps).getTime()) return hit.client;
    return fetchMetadataDocument(deps, clientId);
  }
  if (!clientId.startsWith(OAUTH_DCR_CLIENT_PREFIX)) throw badClient("Cliente desconhecido.");
  const [row] = await deps.db
    .select()
    .from(oauthClient)
    .where(eq(oauthClient.clientId, clientId))
    .limit(1);
  if (!row) throw badClient("Cliente desconhecido.");
  return {
    clientId: row.clientId,
    clientName: row.clientName,
    redirectUris: row.redirectUris,
    kind: "registered",
  };
}

const ALLOWED_GRANT_TYPES = new Set(["authorization_code", "refresh_token"]);

/** Dynamic client registration (RFC 7591). Every client is public: the response says `none`. */
export async function registerClient(
  deps: OAuthDeps,
  body: unknown,
): Promise<ClientRegistrationResponse> {
  const parsed = ClientRegistrationRequest.safeParse(body);
  if (!parsed.success) {
    const redirectIssue = parsed.error.issues.some((i) => i.path[0] === "redirect_uris");
    throw redirectIssue
      ? new OAuthError("invalid_redirect_uri", "Give 1 to 10 redirect addresses (redirect_uris).")
      : new OAuthError("invalid_client_metadata", "Invalid client metadata.");
  }
  const input = parsed.data;
  if (!input.redirect_uris.every(isAllowedRedirectUri)) {
    throw new OAuthError(
      "invalid_redirect_uri",
      "Redirect addresses must be https, http on localhost or an app scheme.",
    );
  }
  if (input.grant_types && !input.grant_types.every((g) => ALLOWED_GRANT_TYPES.has(g))) {
    throw new OAuthError("invalid_client_metadata", "Only authorization_code and refresh_token are accepted.");
  }
  if (input.response_types && !input.response_types.every((r) => r === "code")) {
    throw new OAuthError("invalid_client_metadata", "Only response_type code is accepted.");
  }

  const [org] = await deps.db
    .select({ id: organization.id })
    .from(organization)
    .orderBy(asc(organization.createdAt))
    .limit(1);
  if (!org) throw new OAuthError("server_error", "No organization configured.");

  const clientId = OAUTH_DCR_CLIENT_PREFIX + randomBytes(16).toString("base64url");
  const clientName = input.client_name || "Agente MCP";
  const [row] = await deps.db
    .insert(oauthClient)
    .values({ organizationId: org.id, clientId, clientName, redirectUris: input.redirect_uris })
    .returning();
  return {
    client_id: row.clientId,
    client_id_issued_at: Math.floor(row.createdAt.getTime() / 1000),
    client_name: row.clientName,
    redirect_uris: row.redirectUris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
}

// ---------------------------------------------------------------- authorization

export type AuthorizationRequest = {
  client: ResolvedClient;
  redirectUri: string;
  codeChallenge: string;
  resource: string;
  /** Returned untouched to the client. */
  state?: string;
};

export type AuthorizeOutcome =
  | { ok: true; request: AuthorizationRequest }
  /**
   * Error sent back to the client's redirect URI (RFC 6749 §4.1.2.1), only after the person acts on
   * the consent page (clients are self-registered, so an automatic redirect would be an open
   * redirector, RFC 9700 §4.11.1). `message` is what the page shows meanwhile.
   */
  | { ok: false; redirect: string; message: string }
  /** Error shown to the person: the client or redirect URI cannot be trusted with a redirect. */
  | { ok: false; message: string };

/** Builds the redirect back to the client, keeping `state` byte for byte and adding `iss` (RFC 9207). */
export function clientRedirect(
  issuer: string,
  redirectUri: string,
  params: Record<string, string>,
  state: string | undefined,
): string {
  const url = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  if (state !== undefined) url.searchParams.set("state", state);
  url.searchParams.set("iss", issuer);
  return url.href;
}

const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;

/**
 * Validates an authorization request. The client and redirect URI are checked first; until both are
 * trusted no error is redirected. Fetches the client's metadata document when client_id is a URL.
 */
export async function validateAuthorizationRequest(
  deps: OAuthDeps,
  params: AuthorizeParams,
): Promise<AuthorizeOutcome> {
  if (!params.client_id) return { ok: false, message: "Pedido de conexão inválido: falta o client_id." };
  let client: ResolvedClient;
  try {
    client = await resolveClient(deps, params.client_id);
  } catch (e) {
    if (!isOAuthError(e)) throw e;
    return { ok: false, message: `Não foi possível identificar o agente que pediu a conexão. ${e.message}` };
  }
  const redirectUri = params.redirect_uri;
  if (!redirectUri) return { ok: false, message: "Pedido de conexão inválido: falta o redirect_uri." };
  if (!matchesRedirectUri(client.redirectUris, redirectUri)) {
    return { ok: false, message: "O endereço de retorno não está registrado para este agente." };
  }

  const fail = (error: OAuthErrorCode, description: string): AuthorizeOutcome => ({
    ok: false,
    message: `O pedido de conexão é inválido: ${description}`,
    redirect: clientRedirect(
      deps.issuer,
      redirectUri,
      { error, error_description: description },
      params.state,
    ),
  });
  if (params.response_type !== "code") {
    return fail("unsupported_response_type", "Only response_type=code is accepted.");
  }
  if (params.code_challenge_method !== "S256" || !params.code_challenge) {
    return fail("invalid_request", "PKCE with code_challenge_method=S256 is required.");
  }
  if (!CHALLENGE_RE.test(params.code_challenge)) {
    return fail("invalid_request", "Invalid code_challenge.");
  }
  let resource: string;
  try {
    resource = checkResource(deps.issuer, params.resource);
  } catch (e) {
    if (!isOAuthError(e)) throw e;
    return fail(e.error, e.message);
  }
  return {
    ok: true,
    request: {
      client,
      redirectUri,
      codeChallenge: params.code_challenge,
      resource,
      ...(params.state !== undefined ? { state: params.state } : {}),
    },
  };
}

/** The person's organization membership (oldest first), or null. Only members can connect agents. */
export async function membershipOf(
  db: Db,
  userId: string,
): Promise<{ organizationId: string } | null> {
  const [m] = await db
    .select({ organizationId: orgMember.organizationId })
    .from(orgMember)
    .where(eq(orgMember.userId, userId))
    .orderBy(asc(orgMember.createdAt))
    .limit(1);
  return m ?? null;
}

/** "30/11/2026" in the organization's timezone. */
function dayOf(date: Date, timeZone = "America/Sao_Paulo"): string {
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone }).format(date);
}

/** Nickname proposed on consent when the person types none: client name and the day ("Claude · 30/11/2026"). */
export function defaultNickname(clientName: string, now: Date): string {
  return `${clientName.slice(0, CONNECTION_NICKNAME_MAX - 13).trim()} · ${dayOf(now)}`;
}

/** The nickname typed on consent, trimmed and capped, or the default when blank. */
export function connectionNickname(typed: string | undefined, clientName: string, now: Date): string {
  const value = (typed ?? "").replace(/\s+/g, " ").trim().slice(0, CONNECTION_NICKNAME_MAX).trim();
  return value || defaultNickname(clientName, now);
}

/**
 * The person approved: issue a single-use code and return the redirect to the client. Every approval
 * becomes its own connection on exchange, named by `nickname` (default: client name and day).
 */
export async function approveAuthorization(
  deps: OAuthDeps,
  input: { userId: string; request: AuthorizationRequest; nickname?: string },
): Promise<string> {
  const membership = await membershipOf(deps.db, input.userId);
  if (!membership) {
    throw forbidden("Your account is not part of an organization in Caldo yet. Ask an admin to add you.");
  }
  const { request } = input;
  const code = generate(OAUTH_CODE_PREFIX);
  await deps.db.insert(oauthCode).values({
    organizationId: membership.organizationId,
    userId: input.userId,
    clientId: request.client.clientId,
    clientName: request.client.clientName,
    nickname: connectionNickname(input.nickname, request.client.clientName, nowOf(deps)),
    codeHash: hashSecret(code),
    codeChallenge: request.codeChallenge,
    redirectUri: request.redirectUri,
    resource: request.resource,
    expiresAt: new Date(nowOf(deps).getTime() + CODE_TTL_MS),
  });
  return clientRedirect(deps.issuer, request.redirectUri, { code }, request.state);
}

/** The person denied: `access_denied` back to the client. */
export function denyAuthorization(deps: Pick<OAuthDeps, "issuer">, request: AuthorizationRequest): string {
  return clientRedirect(
    deps.issuer,
    request.redirectUri,
    { error: "access_denied", error_description: "The person denied the connection." },
    request.state,
  );
}

// ---------------------------------------------------------------- tokens

/**
 * Condition on `oauth_grant`: the grant is a live connection at `now`. It is not revoked and still
 * holds a usable token: an unrevoked, unexpired access token, or an unrevoked, unexpired refresh
 * token not rotated yet. Every authorization creates a new grant (`createGrant`) and nothing retires
 * the old one, so a client that signs in again leaves its previous grant behind; that grant stops
 * counting once its tokens expire (refresh tokens live 30 days). Rows are kept, never deleted.
 */
export function liveGrantSql(now: Date): SQL {
  return sql`(${oauthGrant.revokedAt} is null and exists (
    select 1 from ${oauthToken}
    where ${oauthToken.grantId} = ${oauthGrant.id}
      and ${oauthToken.revokedAt} is null
      and ${oauthToken.expiresAt} > ${now.toISOString()}::timestamptz
      and (${oauthToken.kind} = 'access' or ${oauthToken.usedAt} is null)
  ))`;
}

/** Revokes every token of a grant, and the grant itself when `grantToo`. */
export async function revokeGrant(db: Db, grantId: string, now: Date, grantToo: boolean): Promise<void> {
  await db
    .update(oauthToken)
    .set({ revokedAt: now })
    .where(and(eq(oauthToken.grantId, grantId), isNull(oauthToken.revokedAt)));
  if (grantToo) {
    await db
      .update(oauthGrant)
      .set({ revokedAt: now })
      .where(and(eq(oauthGrant.id, grantId), isNull(oauthGrant.revokedAt)));
  }
}

async function issueTokens(db: Db, grant: OAuthGrant, resource: string, now: Date): Promise<TokenResponse> {
  const access = generate(OAUTH_ACCESS_PREFIX);
  const refresh = generate(OAUTH_REFRESH_PREFIX);
  await db.insert(oauthToken).values([
    {
      organizationId: grant.organizationId,
      grantId: grant.id,
      kind: "access",
      tokenHash: hashSecret(access),
      resource,
      expiresAt: new Date(now.getTime() + ACCESS_TOKEN_TTL_SECONDS * 1000),
    },
    {
      organizationId: grant.organizationId,
      grantId: grant.id,
      kind: "refresh",
      tokenHash: hashSecret(refresh),
      resource,
      expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_MS),
    },
  ]);
  return {
    access_token: access,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    refresh_token: refresh,
  };
}

const invalidGrant = (message: string) => new OAuthError("invalid_grant", message);

function required(value: string | undefined, name: string): string {
  if (!value) throw new OAuthError("invalid_request", `Missing parameter: ${name}.`);
  return value;
}

/**
 * A new grant per authorization, never reused by person + client: the same client re-authorized
 * (e.g. Claude Code signed in to another account on the same machine) is a separate connection.
 */
async function createGrant(
  db: Db,
  input: { organizationId: string; userId: string; clientId: string; clientName: string; nickname: string },
  now: Date,
): Promise<OAuthGrant> {
  const [created] = await db
    .insert(oauthGrant)
    .values({ ...input, clientLabel: clientLabelFromName(input.clientName), createdAt: now })
    .returning();
  return created;
}

async function exchangeCode(deps: OAuthDeps, req: TokenRequest): Promise<TokenResponse> {
  const code = required(req.code, "code");
  const verifier = required(req.code_verifier, "code_verifier");
  const redirectUri = required(req.redirect_uri, "redirect_uri");
  const clientId = required(req.client_id, "client_id");
  if (!VERIFIER_RE.test(verifier)) throw new OAuthError("invalid_request", "Invalid code_verifier.");
  const now = nowOf(deps);

  const [row] = await deps.db
    .select()
    .from(oauthCode)
    .where(eq(oauthCode.codeHash, hashSecret(code)))
    .limit(1);
  if (!row) throw invalidGrant("Invalid authorization code.");

  // Consume first, atomically: a code works once, even under concurrent requests.
  const [consumed] = await deps.db
    .update(oauthCode)
    .set({ usedAt: now })
    .where(and(eq(oauthCode.id, row.id), isNull(oauthCode.usedAt)))
    .returning({ id: oauthCode.id });
  if (!consumed) {
    // Replayed code: revoke what it already produced (RFC 6749 §4.1.2).
    if (row.grantId) await revokeGrant(deps.db, row.grantId, now, false);
    throw invalidGrant("Authorization code already used.");
  }
  if (row.expiresAt.getTime() <= now.getTime()) throw invalidGrant("Authorization code expired.");
  if (row.clientId !== clientId) throw invalidGrant("Code issued to another client.");
  if (row.redirectUri !== redirectUri) throw invalidGrant("redirect_uri differs from the one used in the authorization.");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  if (!sameString(challenge, row.codeChallenge)) throw invalidGrant("code_verifier does not match (PKCE).");
  const resource = checkResource(deps.issuer, req.resource);
  if (resource !== row.resource) {
    throw new OAuthError("invalid_target", "resource differs from the one used in the authorization.");
  }
  const membership = await membershipOf(deps.db, row.userId);
  if (!membership) throw invalidGrant("The account is no longer part of an organization.");

  const grant = await createGrant(deps.db, {
    organizationId: membership.organizationId,
    userId: row.userId,
    clientId: row.clientId,
    clientName: row.clientName,
    nickname: row.nickname ?? defaultNickname(row.clientName, row.createdAt),
  }, now);
  await deps.db.update(oauthCode).set({ grantId: grant.id }).where(eq(oauthCode.id, row.id));
  return issueTokens(deps.db, grant, resource, now);
}

async function refresh(deps: OAuthDeps, req: TokenRequest): Promise<TokenResponse> {
  const secret = required(req.refresh_token, "refresh_token");
  const clientId = required(req.client_id, "client_id");
  const now = nowOf(deps);
  if (!secret.startsWith(OAUTH_REFRESH_PREFIX)) throw invalidGrant("Invalid refresh token.");

  const [row] = await deps.db
    .select({ token: oauthToken, grant: oauthGrant })
    .from(oauthToken)
    .innerJoin(oauthGrant, eq(oauthToken.grantId, oauthGrant.id))
    .where(and(eq(oauthToken.tokenHash, hashSecret(secret)), eq(oauthToken.kind, "refresh")))
    .limit(1);
  if (!row || row.token.revokedAt || row.grant.revokedAt) throw invalidGrant("Invalid refresh token.");
  if (row.grant.clientId !== clientId) throw invalidGrant("Refresh token issued to another client.");

  const reused = async () => {
    // A rotated refresh token came back: someone holds a copy. Disconnect the grant.
    await revokeGrant(deps.db, row.grant.id, now, true);
    return invalidGrant("Refresh token already used; the connection was ended for security.");
  };
  if (row.token.usedAt) throw await reused();
  if (row.token.expiresAt.getTime() <= now.getTime()) throw invalidGrant("Refresh token expirado.");
  const resource = checkResource(deps.issuer, req.resource);
  if (resource !== row.token.resource) {
    throw new OAuthError("invalid_target", "resource differs from the authorized one.");
  }
  if (!(await membershipOf(deps.db, row.grant.userId))) {
    throw invalidGrant("The account is no longer part of an organization.");
  }

  const [rotated] = await deps.db
    .update(oauthToken)
    .set({ usedAt: now })
    .where(and(eq(oauthToken.id, row.token.id), isNull(oauthToken.usedAt)))
    .returning({ id: oauthToken.id });
  if (!rotated) throw await reused();
  return issueTokens(deps.db, row.grant, resource, now);
}

/** POST /oauth/token: authorization_code (with PKCE) and refresh_token (with rotation). */
export async function exchangeToken(deps: OAuthDeps, req: TokenRequest): Promise<TokenResponse> {
  if (req.grant_type === "authorization_code") return exchangeCode(deps, req);
  if (req.grant_type === "refresh_token") return refresh(deps, req);
  if (!req.grant_type) throw new OAuthError("invalid_request", "Missing parameter: grant_type.");
  throw new OAuthError("unsupported_grant_type", "Only authorization_code and refresh_token are accepted.");
}

/**
 * POST /oauth/revoke (RFC 7009). Unknown tokens and tokens of another client are ignored. Revoking a
 * refresh token ends the connection; revoking an access token ends only that token.
 */
export async function revokeOAuthToken(
  deps: OAuthDeps,
  input: { token: string; client_id?: string },
): Promise<void> {
  const now = nowOf(deps);
  const [row] = await deps.db
    .select({ token: oauthToken, grant: oauthGrant })
    .from(oauthToken)
    .innerJoin(oauthGrant, eq(oauthToken.grantId, oauthGrant.id))
    .where(eq(oauthToken.tokenHash, hashSecret(input.token)))
    .limit(1);
  if (!row) return;
  if (input.client_id !== undefined && input.client_id !== row.grant.clientId) return;
  if (row.token.kind === "refresh") {
    await revokeGrant(deps.db, row.grant.id, now, true);
    return;
  }
  await deps.db
    .update(oauthToken)
    .set({ revokedAt: now })
    .where(and(eq(oauthToken.id, row.token.id), isNull(oauthToken.revokedAt)));
}

export type VerifiedAccess = {
  userId: string;
  organizationId: string;
  clientLabel: string;
  grantId: string;
};

/**
 * Resolves an OAuth access token presented to /mcp, or null when unknown, revoked, expired, issued
 * for another resource or belonging to a revoked connection. Updates the connection's last use at
 * most once a minute.
 */
export async function verifyAccessToken(
  deps: Pick<OAuthDeps, "db" | "issuer" | "now">,
  secret: string,
): Promise<VerifiedAccess | null> {
  if (!secret.startsWith(OAUTH_ACCESS_PREFIX)) return null;
  const now = nowOf(deps);
  const [row] = await deps.db
    .select({ token: oauthToken, grant: oauthGrant })
    .from(oauthToken)
    .innerJoin(oauthGrant, eq(oauthToken.grantId, oauthGrant.id))
    .where(and(eq(oauthToken.tokenHash, hashSecret(secret)), eq(oauthToken.kind, "access")))
    .limit(1);
  if (!row || row.token.revokedAt || row.grant.revokedAt) return null;
  if (row.token.expiresAt.getTime() <= now.getTime()) return null;
  if (row.token.resource !== mcpResource(deps.issuer)) return null;
  const last = row.grant.lastUsedAt;
  if (!last || now.getTime() - last.getTime() >= GRANT_LAST_USED_RESOLUTION_MS) {
    await deps.db.update(oauthGrant).set({ lastUsedAt: now }).where(eq(oauthGrant.id, row.grant.id));
  }
  return {
    userId: row.grant.userId,
    organizationId: row.grant.organizationId,
    clientLabel: row.grant.clientLabel,
    grantId: row.grant.id,
  };
}
