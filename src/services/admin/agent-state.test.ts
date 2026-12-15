import { describe, expect, it } from "vitest";
import { apiToken, identity, oauthGrant, oauthToken } from "@/db/schema";
import { createWorld } from "../testing";
import { agentStateOf, agentStates } from "./agent-state";

describe("agentStateOf", () => {
  it("no login is not_joined, whatever the credentials", () => {
    expect(agentStateOf({ joined: false, uses: [] })).toEqual({ state: "not_joined", clients: [], last_used_at: null });
  });

  it("login without a used credential is no_agent", () => {
    expect(agentStateOf({ joined: true, uses: [] })).toEqual({ state: "no_agent", clients: [], last_used_at: null });
  });

  it("connected lists distinct client labels, most recent first", () => {
    const at = (iso: string) => new Date(iso);
    expect(
      agentStateOf({
        joined: true,
        uses: [
          { client_label: "chatgpt", last_used_at: at("2026-11-08T10:00:00Z") },
          { client_label: "claude-code", last_used_at: at("2026-11-10T10:00:00Z") },
          { client_label: "chatgpt", last_used_at: at("2026-11-09T10:00:00Z") },
          { client_label: null, last_used_at: at("2026-11-01T10:00:00Z") },
        ],
      }),
    ).toEqual({ state: "connected", clients: ["claude-code", "chatgpt"], last_used_at: "2026-11-10T10:00:00.000Z" });
  });
});

describe("agentStates", () => {
  it("counts used personal tokens and active OAuth connections, not revoked ones", async () => {
    const w = await createWorld();
    const { member, lead, other } = w.users;
    for (const userId of [member, lead, other]) {
      await w.db.insert(identity).values({ organizationId: w.orgId, userId, provider: "github", providerUserId: `gh-${userId}` });
    }
    await w.db.insert(apiToken).values({
      organizationId: w.orgId,
      userId: member,
      name: "laptop",
      tokenHash: "hash-member",
      prefix: "caldo_pat_test",
      clientLabel: "claude-code",
      lastUsedAt: new Date("2026-11-09T12:00:00.000Z"),
    });
    const grant = {
      organizationId: w.orgId,
      clientId: "https://chatgpt.example/client",
      clientName: "ChatGPT",
      clientLabel: "chatgpt",
      lastUsedAt: new Date("2026-11-10T12:00:00.000Z"),
    };
    const grants = await w.db
      .insert(oauthGrant)
      .values([
        { ...grant, userId: member },
        { ...grant, userId: lead },
        { ...grant, userId: other, revokedAt: new Date("2026-11-10T13:00:00.000Z") },
      ])
      .returning();
    await w.db.insert(oauthToken).values(
      grants.map((g, i) => ({
        organizationId: w.orgId,
        grantId: g.id,
        kind: "refresh" as const,
        tokenHash: `hash-refresh-${i}`,
        resource: "https://caldo.example/mcp",
        expiresAt: new Date("2026-12-10T13:00:00.000Z"),
      })),
    );

    const states = await agentStates(w.db, w.orgId, [member, lead, other], w.clock.t);
    expect(states.get(member)).toEqual({
      state: "connected",
      clients: ["chatgpt", "claude-code"],
      last_used_at: "2026-11-10T12:00:00.000Z",
    });
    expect(states.get(lead)?.clients).toEqual(["chatgpt"]);
    expect(states.get(other)?.state).toBe("no_agent");
  });

  it("ignores a grant left behind by a later sign-in once its tokens expired or were revoked (CALDO-28)", async () => {
    const w = await createWorld();
    const { member } = w.users;
    await w.db.insert(identity).values({ organizationId: w.orgId, userId: member, provider: "github", providerUserId: "gh-m" });
    const [old] = await w.db
      .insert(oauthGrant)
      .values({
        organizationId: w.orgId,
        userId: member,
        clientId: "claude-code-client",
        clientName: "Claude Code",
        clientLabel: "claude-code",
        lastUsedAt: new Date("2026-10-01T12:00:00.000Z"),
      })
      .returning();
    await w.db.insert(oauthToken).values([
      // Expired access and refresh tokens, and a refresh token still in date but revoked.
      { organizationId: w.orgId, grantId: old.id, kind: "access", tokenHash: "a-old", resource: "r", expiresAt: new Date("2026-10-01T13:00:00.000Z") },
      { organizationId: w.orgId, grantId: old.id, kind: "refresh", tokenHash: "r-old", resource: "r", expiresAt: new Date("2026-10-31T12:00:00.000Z") },
      { organizationId: w.orgId, grantId: old.id, kind: "refresh", tokenHash: "r-rev", resource: "r", expiresAt: new Date("2026-12-01T12:00:00.000Z"), revokedAt: new Date("2026-11-01T12:00:00.000Z") },
    ]);
    expect((await agentStates(w.db, w.orgId, [member], w.clock.t)).get(member)?.state).toBe("no_agent");
  });
});
