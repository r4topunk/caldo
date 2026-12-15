import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { AdminPersonSchema, CreateTokenOutput, ListPeopleOutput, ListTokensOutput } from "@/contracts";
import { apiToken, identity, orgMember, projectMember, user } from "@/db/schema";
import { createCard } from "../cards";
import { createWorld, errorOf, type World } from "../testing";
import { verifyToken } from "../tokens";
import { findOrCreateGithubUser } from "../users";
import { createAgent, createAgentToken, listAgentTokens, revokeAgentToken } from "./agents";
import { addPerson, listPeople, removePerson, setOrgRole } from "./people";

let w: World;

beforeEach(async () => {
  w = await createWorld();
});

const admin = () => w.ctx(w.users.admin, "web");

async function makeRevisor(extra: Partial<Parameters<typeof createAgent>[1]> = {}) {
  return createAgent(admin(), { handle: "revisor", display_name: "Revisor de PR", projects: ["solar"], ...extra });
}

describe("createAgent", () => {
  it("creates an agent member with no identity, listed with the badge flag and joined from the start", async () => {
    const created = AdminPersonSchema.parse(
      await makeRevisor({ avatar_url: "https://example.com/bot.png" }),
    );
    expect(created).toMatchObject({
      person: { handle: "revisor", name: "Revisor de PR", avatar_url: "https://example.com/bot.png", is_agent: true },
      role: "member",
      projects: [{ project: expect.objectContaining({ slug: "solar" }), role: "member" }],
      agent: { state: "no_agent", clients: [] },
    });
    const [row] = await w.db.select().from(user).where(eq(user.handle, "revisor"));
    expect(row.kind).toBe("agent");
    expect(await w.db.select().from(identity).where(eq(identity.userId, row.id))).toEqual([]);

    const people = ListPeopleOutput.parse(await listPeople(admin())).people;
    expect(people.find((p) => p.person.handle === "revisor")?.person.is_agent).toBe(true);
    expect(people.find((p) => p.person.handle === "member")?.person.is_agent).toBeUndefined();
  });

  it("takes an org role", async () => {
    const created = await createAgent(admin(), { handle: "gerente", display_name: "Gerente", role: "admin" });
    expect(created.role).toBe("admin");
  });

  it("refuses a handle taken by a person, and addPerson refuses an agent's handle", async () => {
    expect(await errorOf(() => createAgent(admin(), { handle: "member", display_name: "x" }))).toMatchObject({
      code: "invalid_value",
    });
    await makeRevisor();
    await removePerson(admin(), { handle: "revisor" });
    expect(await errorOf(() => addPerson(admin(), { handle: "revisor" }))).toMatchObject({
      code: "invalid_value",
      message: "@revisor is an agent: add it as an agent.",
    });
  });

  it("refuses an agent that is already in the organization", async () => {
    await makeRevisor();
    expect(await errorOf(() => makeRevisor())).toMatchObject({ code: "invalid_value" });
  });

  it("brings a removed agent back on the same user row with the new name", async () => {
    const first = await makeRevisor();
    await removePerson(admin(), { handle: "revisor" });
    const again = await createAgent(admin(), { handle: "revisor", display_name: "Revisor 2" });
    expect(again.person).toMatchObject({ handle: first.person.handle, name: "Revisor 2", is_agent: true });
    expect(await w.db.select().from(user).where(eq(user.handle, "revisor"))).toHaveLength(1);
  });
});

describe("agent tokens", () => {
  it("issues a caldo_pat_ token whose client label defaults to the handle, lists it, revokes it", async () => {
    await makeRevisor();
    const created = CreateTokenOutput.parse(await createAgentToken(admin(), { handle: "revisor", name: "mac mini" }));
    expect(created.secret.startsWith("caldo_pat_")).toBe(true);
    expect(created.token.client_label).toBe("revisor");

    const [row] = await w.db.select().from(apiToken).where(eq(apiToken.id, created.token.id));
    const [agentRow] = await w.db.select().from(user).where(eq(user.handle, "revisor"));
    expect(row.userId).toBe(agentRow.id);
    expect(row.tokenHash).not.toContain(created.secret);
    expect((await verifyToken({ db: w.db }, created.secret))?.userId).toBe(agentRow.id);

    const labeled = await createAgentToken(admin(), { handle: "revisor", name: "ci", client_label: "openclaw" });
    expect(labeled.token.client_label).toBe("openclaw");

    const listed = ListTokensOutput.parse(await listAgentTokens(admin(), { handle: "revisor" }));
    expect(listed.tokens.map((t) => t.name)).toEqual(["ci", "mac mini"]);
    expect(JSON.stringify(listed)).not.toContain(created.secret);

    const revoked = await revokeAgentToken(admin(), { handle: "revisor", id: created.token.id });
    expect(revoked.revoked_at).not.toBeNull();
    expect(await verifyToken({ db: w.db }, created.secret)).toBeNull();
    // Idempotent.
    expect((await revokeAgentToken(admin(), { handle: "revisor", id: created.token.id })).revoked_at).toBe(
      revoked.revoked_at,
    );
  });

  it("a used token makes the agent connected in the people list", async () => {
    await makeRevisor();
    const { secret } = await createAgentToken(admin(), { handle: "revisor", name: "mac mini" });
    await verifyToken({ db: w.db }, secret);
    const people = (await listPeople(admin())).people;
    expect(people.find((p) => p.person.handle === "revisor")?.agent).toMatchObject({
      state: "connected",
      clients: ["revisor"],
    });
  });

  it("is not_found for a person, an unknown handle, a removed agent and another agent's token", async () => {
    await makeRevisor();
    await createAgent(admin(), { handle: "gerente", display_name: "Gerente" });
    const { token } = await createAgentToken(admin(), { handle: "gerente", name: "x" });
    for (const handle of ["member", "ninguem"]) {
      expect(await errorOf(() => createAgentToken(admin(), { handle, name: "x" }))).toMatchObject({ code: "not_found" });
      expect(await errorOf(() => listAgentTokens(admin(), { handle }))).toMatchObject({ code: "not_found" });
    }
    expect(await errorOf(() => revokeAgentToken(admin(), { handle: "revisor", id: token.id }))).toMatchObject({
      code: "not_found",
    });
    await removePerson(admin(), { handle: "revisor" });
    expect(await errorOf(() => createAgentToken(admin(), { handle: "revisor", name: "x" }))).toMatchObject({
      code: "not_found",
    });
  });

  it("removing an agent revokes its tokens and memberships, like a person", async () => {
    await makeRevisor();
    const { secret } = await createAgentToken(admin(), { handle: "revisor", name: "x" });
    await removePerson(admin(), { handle: "revisor" });
    expect(await verifyToken({ db: w.db }, secret)).toBeNull();
    const [agentRow] = await w.db.select().from(user).where(eq(user.handle, "revisor"));
    expect(await w.db.select().from(orgMember).where(eq(orgMember.userId, agentRow.id))).toEqual([]);
    expect(await w.db.select().from(projectMember).where(eq(projectMember.userId, agentRow.id))).toEqual([]);
  });
});

describe("non-admins", () => {
  it("get not_found on every agent service", async () => {
    await makeRevisor();
    const { token } = await createAgentToken(admin(), { handle: "revisor", name: "x" });
    for (const who of [w.users.member, w.users.lead, w.users.viewer]) {
      const ctx = w.ctx(who, "web");
      expect(await errorOf(() => createAgent(ctx, { handle: "bot", display_name: "Bot" }))).toMatchObject({
        code: "not_found",
      });
      expect(await errorOf(() => listAgentTokens(ctx, { handle: "revisor" }))).toMatchObject({ code: "not_found" });
      expect(await errorOf(() => createAgentToken(ctx, { handle: "revisor", name: "x" }))).toMatchObject({
        code: "not_found",
      });
      expect(await errorOf(() => revokeAgentToken(ctx, { handle: "revisor", id: token.id }))).toMatchObject({
        code: "not_found",
      });
    }
  });

  it("an agent with the org admin role passes the service check like any org admin", async () => {
    // An agent with the org admin role passes requireOrgAdmin at the service layer; REST /admin takes
    // a session only, and an agent never has one (see the REST test).
    await createAgent(admin(), { handle: "gerente", display_name: "Gerente", role: "admin" });
    const [g] = await w.db.select().from(user).where(eq(user.handle, "gerente"));
    await expect(listAgentTokens(w.ctx(g.id), { handle: "gerente" })).resolves.toEqual({ tokens: [] });
  });
});

describe("last admin", () => {
  it("an admin agent does not count: the last person admin still cannot be demoted or removed", async () => {
    await createAgent(admin(), { handle: "gerente", display_name: "Gerente", role: "admin" });
    expect(await errorOf(() => setOrgRole(admin(), { handle: "admin", role: "member" }))).toMatchObject({
      code: "invalid_value",
    });
    expect(await errorOf(() => removePerson(admin(), { handle: "admin" }))).toMatchObject({ code: "invalid_value" });
    // The agent itself can always be demoted or removed.
    await setOrgRole(admin(), { handle: "gerente", role: "member" });
    await removePerson(admin(), { handle: "gerente" });
  });
});

describe("GitHub login", () => {
  it("never attaches to an agent: a GitHub account with the agent's handle gets its own user", async () => {
    await makeRevisor();
    const login = await findOrCreateGithubUser(w.db, { id: 4242, login: "revisor" });
    expect(login.outcome).toBe("created");
    expect(login.user.handle).toBe("revisor-4242");
    expect(login.user.kind).toBe("person");
    const [agentRow] = await w.db.select().from(user).where(eq(user.handle, "revisor"));
    expect(await w.db.select().from(identity).where(eq(identity.userId, agentRow.id))).toEqual([]);
  });
});

describe("as a card person", () => {
  it("can own a card like a person (owner picker accepts it once it is a project member)", async () => {
    await makeRevisor();
    const card = await createCard(w.ctx(w.users.member), {
      project: "solar",
      title: "Revisar PR 12",
      owner: "revisor",
      status: "todo",
    });
    expect(card.owner).toBe("revisor");
  });
});
