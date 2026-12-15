import { createHash, randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { oauthGrant } from "@/db/schema";
import { isCaldoError } from "@/domain/errors";
import { disconnect, latestAgentUse, listConnections, renameConnection } from "./connections";
import {
  approveAuthorization,
  connectionNickname,
  defaultNickname,
  exchangeToken,
  registerClient,
  validateAuthorizationRequest,
  verifyAccessToken,
  type OAuthDeps,
} from "./oauth";
import { createWorld, type World } from "./testing";
import { createToken, verifyToken } from "./tokens";

const ISSUER = "https://caldo.example";
const REDIRECT = "https://client.example/cb";

let w: World;

function deps(now = w.clock.t): OAuthDeps {
  return { db: w.db, issuer: ISSUER, now };
}

/**
 * Full OAuth flow for one person and client name; returns the access token. `clientId` reuses an
 * existing registration (the same client authorizing again).
 */
async function connect(
  userId: string,
  clientName: string,
  opts: { nickname?: string; clientId?: string } = {},
): Promise<string> {
  const client = opts.clientId
    ? { client_id: opts.clientId }
    : await registerClient(deps(), { client_name: clientName, redirect_uris: [REDIRECT] });
  const verifier = randomBytes(32).toString("base64url");
  const outcome = await validateAuthorizationRequest(deps(), {
    response_type: "code",
    client_id: client.client_id,
    redirect_uri: REDIRECT,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  });
  if (!outcome.ok) throw new Error("invalid request");
  const code = new URL(await approveAuthorization(deps(), { userId, request: outcome.request, nickname: opts.nickname })).searchParams.get("code")!;
  const tokens = await exchangeToken(deps(), {
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    redirect_uri: REDIRECT,
    client_id: client.client_id,
  });
  return tokens.access_token;
}

beforeEach(async () => {
  w = await createWorld();
});

describe("listConnections", () => {
  it("lists only the actor's active connections, most recently used first", async () => {
    await connect(w.users.member, "Claude Code");
    const chatgpt = await connect(w.users.member, "ChatGPT");
    await connect(w.users.other, "Cursor");
    w.clock.set("2026-11-10T13:30:00Z");
    await verifyAccessToken(deps(), chatgpt);

    const { connections } = await listConnections(w.ctx(w.users.member));
    expect(connections.map((c) => [c.client_name, c.client_label])).toEqual([
      ["ChatGPT", "chatgpt"],
      ["Claude Code", "claude-code"],
    ]);
    expect(connections[0].last_used_at).toBe("2026-11-10T13:30:00.000Z");
    expect(connections[1].last_used_at).toBeNull();
  });
});

describe("nicknames and one connection per authorization", () => {
  it("two accounts of the same client are two connections, each with its nickname", async () => {
    const client = await registerClient(deps(), { client_name: "Claude", redirect_uris: [REDIRECT] });
    const personal = await connect(w.users.member, "Claude", { clientId: client.client_id, nickname: "Claude pessoal" });
    w.clock.set("2026-11-10T13:30:00Z");
    const work = await connect(w.users.member, "Claude", { clientId: client.client_id, nickname: "  Claude   SOLAR " });

    const { connections } = await listConnections(w.ctx(w.users.member));
    expect(connections.map((c) => [c.nickname, c.client_name, c.client_label])).toEqual([
      ["Claude SOLAR", "Claude", "claude"],
      ["Claude pessoal", "Claude", "claude"],
    ]);
    // Both stay connected and each token resolves to its own connection.
    const [a, b] = [await verifyAccessToken(deps(), personal), await verifyAccessToken(deps(), work)];
    expect(a && b && a.grantId !== b.grantId).toBe(true);

    // Disconnecting one leaves the other.
    await disconnect(w.ctx(w.users.member), { id: connections[0].id });
    expect(await verifyAccessToken(deps(), work)).toBeNull();
    expect(await verifyAccessToken(deps(), personal)).not.toBeNull();
  });

  it("defaults the nickname to the client name and the day when none is typed", async () => {
    await connect(w.users.member, "Claude Code");
    const [conn] = (await listConnections(w.ctx(w.users.member))).connections;
    expect(conn.nickname).toBe("Claude Code · 10/11/2026");
    expect(defaultNickname("ChatGPT", new Date("2026-12-01T01:00:00Z"))).toBe("ChatGPT · 30/11/2026");
    expect(connectionNickname("   ", "ChatGPT", new Date("2026-11-10T13:00:00Z"))).toBe("ChatGPT · 10/11/2026");
    expect(connectionNickname("x".repeat(80), "ChatGPT", w.clock.t)).toHaveLength(60);
    expect(defaultNickname("y".repeat(80), w.clock.t).length).toBeLessThanOrEqual(60);
  });

  it("renames only the actor's active connections", async () => {
    await connect(w.users.member, "Claude", { nickname: "Claude" });
    const ctx = w.ctx(w.users.member);
    const [conn] = (await listConnections(ctx)).connections;
    const renamed = await renameConnection(ctx, { id: conn.id, nickname: "Claude do trabalho" });
    expect(renamed.nickname).toBe("Claude do trabalho");
    expect((await listConnections(ctx)).connections[0].nickname).toBe("Claude do trabalho");

    for (const other of [w.users.other, w.users.admin]) {
      try {
        await renameConnection(w.ctx(other), { id: conn.id, nickname: "x" });
        throw new Error("expected not_found");
      } catch (e) {
        expect(isCaldoError(e) && e.code).toBe("not_found");
      }
    }
    await disconnect(ctx, { id: conn.id });
    try {
      await renameConnection(ctx, { id: conn.id, nickname: "y" });
      throw new Error("expected not_found");
    } catch (e) {
      expect(isCaldoError(e) && e.code).toBe("not_found");
    }
  });
});

describe("stale connections (CALDO-28)", () => {
  it("a grant left behind by a later sign-in stops counting once its tokens expire; rows are kept", async () => {
    const ctx = w.ctx(w.users.member);
    const client = await registerClient(deps(), { client_name: "Claude Code", redirect_uris: [REDIRECT] });
    await connect(w.users.member, "Claude Code", { clientId: client.client_id, nickname: "antigo" });
    w.clock.set("2026-11-25T13:00:00Z"); // signs in again, 15 days later
    await connect(w.users.member, "Claude Code", { clientId: client.client_id, nickname: "novo" });
    expect((await listConnections(ctx)).connections.map((c) => c.nickname)).toEqual(["novo", "antigo"]);

    // 30 days after the first sign-in its refresh token expired: only the new one is a connection.
    w.clock.set("2026-12-10T13:00:01Z");
    const { connections } = await listConnections(ctx);
    expect(connections.map((c) => c.nickname)).toEqual(["novo"]);
    expect(await latestAgentUse(ctx)).toEqual({ client_label: "claude-code", last_used_at: connections[0].connected_at });
    expect(await w.db.select().from(oauthGrant)).toHaveLength(2);

    // Once every token is gone, no connection is left at all.
    w.clock.set("2026-12-25T13:00:01Z");
    expect((await listConnections(ctx)).connections).toEqual([]);
    expect(await latestAgentUse(ctx)).toBeNull();
  });

  it("a refreshed connection stays live after its first tokens expire", async () => {
    const ctx = w.ctx(w.users.member);
    const client = await registerClient(deps(), { client_name: "ChatGPT", redirect_uris: [REDIRECT] });
    const verifier = randomBytes(32).toString("base64url");
    const outcome = await validateAuthorizationRequest(deps(), {
      response_type: "code",
      client_id: client.client_id,
      redirect_uri: REDIRECT,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    });
    if (!outcome.ok) throw new Error("invalid request");
    const code = new URL(await approveAuthorization(deps(), { userId: w.users.member, request: outcome.request })).searchParams.get("code")!;
    const first = await exchangeToken(deps(), {
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: REDIRECT,
      client_id: client.client_id,
    });
    w.clock.set("2026-12-01T13:00:00Z");
    await exchangeToken(deps(), { grant_type: "refresh_token", refresh_token: first.refresh_token, client_id: client.client_id });
    w.clock.set("2026-12-20T13:00:00Z"); // the first refresh token expired, the rotated one did not
    expect((await listConnections(ctx)).connections).toHaveLength(1);
  });
});

describe("disconnect", () => {
  it("ends the connection and its tokens; idempotent", async () => {
    const access = await connect(w.users.member, "ChatGPT");
    const ctx = w.ctx(w.users.member);
    const [conn] = (await listConnections(ctx)).connections;
    await disconnect(ctx, { id: conn.id });
    await disconnect(ctx, { id: conn.id });
    expect((await listConnections(ctx)).connections).toEqual([]);
    expect(await verifyAccessToken(deps(), access)).toBeNull();
  });

  it("someone else's connection is not_found and stays connected", async () => {
    const access = await connect(w.users.other, "Cursor");
    const [conn] = (await listConnections(w.ctx(w.users.other))).connections;
    for (const userId of [w.users.member, w.users.admin]) {
      try {
        await disconnect(w.ctx(userId), { id: conn.id });
        throw new Error("expected not_found");
      } catch (e) {
        expect(isCaldoError(e) && e.code).toBe("not_found");
      }
    }
    expect(await verifyAccessToken(deps(), access)).not.toBeNull();
  });
});

describe("latestAgentUse", () => {
  it("counts an approved OAuth connection before its first use, like the Agentes list", async () => {
    const ctx = w.ctx(w.users.member);
    await connect(w.users.member, "Claude");
    const { connections } = await listConnections(ctx);
    expect(connections).toHaveLength(1);
    expect(connections[0].last_used_at).toBeNull();
    expect(await latestAgentUse(ctx)).toEqual({
      client_label: "claude",
      last_used_at: connections[0].connected_at,
    });
  });

  it("returns the most recent of OAuth connections and personal tokens", async () => {
    const ctx = w.ctx(w.users.member);
    expect(await latestAgentUse(ctx)).toBeNull();

    const { secret } = await createToken(ctx, { name: "script", client_label: "openclaw" });
    await verifyToken({ db: w.db, now: new Date("2026-11-10T12:00:00Z") }, secret);
    expect(await latestAgentUse(ctx)).toEqual({
      client_label: "openclaw",
      last_used_at: "2026-11-10T12:00:00.000Z",
    });

    const access = await connect(w.users.member, "Claude");
    await verifyAccessToken(deps(new Date("2026-11-10T13:45:00Z")), access);
    expect(await latestAgentUse(ctx)).toEqual({ client_label: "claude", last_used_at: "2026-11-10T13:45:00.000Z" });
  });
});
