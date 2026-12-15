import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { AdminPersonSchema, ListPeopleOutput } from "@/contracts";
import { apiToken, identity, oauthGrant, oauthToken, orgMember, project, projectMember, session, user } from "@/db/schema";
import { findOrCreateGithubUser } from "../users";
import { createWorld, errorOf, type World } from "../testing";
import { createToken, verifyToken } from "../tokens";
import { createCard, getCard, setStatus } from "../cards";
import { queryCards } from "../card-query";
import { createSession } from "../sessions";
import { addPerson, listPeople, removePerson, setOrgRole } from "./people";

let w: World;

beforeEach(async () => {
  w = await createWorld();
});

describe("listPeople", () => {
  it("lists every org member with role, projects and agent state, admins first", async () => {
    const out = ListPeopleOutput.parse(await listPeople(w.ctx(w.users.admin)));
    expect(out.people[0].person.handle).toBe("admin");
    expect(out.people[0].role).toBe("admin");
    expect(out.people).toHaveLength(7);
    const lead = out.people.find((p) => p.person.handle === "lead")!;
    expect(lead.projects).toEqual([{ project: expect.objectContaining({ slug: "solar" }), role: "lead" }]);
    expect(lead.agent.state).toBe("not_joined");
  });

  it("leaves archived projects out of the memberships", async () => {
    await w.db.update(project).set({ archivedAt: new Date() }).where(eq(project.id, w.projects.grove));
    const out = await listPeople(w.ctx(w.users.admin));
    expect(out.people.find((p) => p.person.handle === "groveonly")!.projects).toEqual([]);
  });

  it.each(["lead", "member", "viewer", "outsider"] as const)("%s gets not_found", async (who) => {
    expect(await errorOf(() => listPeople(w.ctx(w.users[who])))).toMatchObject({ code: "not_found" });
  });
});

describe("addPerson", () => {
  it("creates a user with the handle and no identity; the first GitHub login attaches to it", async () => {
    const added = AdminPersonSchema.parse(
      await addPerson(w.ctx(w.users.admin), { handle: "xvito", projects: ["SOLAR"] }),
    );
    expect(added).toMatchObject({
      person: { handle: "xvito" },
      role: "member",
      projects: [{ project: { slug: "solar" }, role: "member" }],
      agent: { state: "not_joined" },
    });

    const login = await findOrCreateGithubUser(w.db, { id: 4242, login: "XVito", name: "Vito" });
    expect(login.outcome).toBe("attached");
    const people = await listPeople(w.ctx(w.users.admin));
    const vito = people.people.find((p) => p.person.handle === "xvito")!;
    expect(vito.agent.state).toBe("no_agent");
    expect(vito.person.name).toBe("Vito");
  });

  it("refuses a handle already in the organization, case-insensitively", async () => {
    expect(await errorOf(() => addPerson(w.ctx(w.users.admin), { handle: "LEAD" }))).toMatchObject({
      code: "invalid_value",
      message: "@LEAD is already in the organization.",
    });
  });

  it("adds back a person removed earlier, on the same user row", async () => {
    await removePerson(w.ctx(w.users.admin), { handle: "member" });
    const back = await addPerson(w.ctx(w.users.admin), { handle: "member" });
    expect(back.person.handle).toBe("member");
    const [row] = await w.db.select().from(user).where(eq(user.handle, "member"));
    expect(row.id).toBe(w.users.member);
  });

  it("an unknown project is not_found and nothing is created", async () => {
    expect(
      await errorOf(() => addPerson(w.ctx(w.users.admin), { handle: "novo", projects: ["NOPE"] })),
    ).toMatchObject({ code: "not_found" });
    expect(await w.db.select().from(user).where(eq(user.handle, "novo"))).toEqual([]);
  });

  it("non-admins get not_found", async () => {
    expect(await errorOf(() => addPerson(w.ctx(w.users.lead), { handle: "novo" }))).toMatchObject({
      code: "not_found",
    });
  });
});

describe("setOrgRole", () => {
  it("promotes and demotes", async () => {
    const promoted = await setOrgRole(w.ctx(w.users.admin), { handle: "member", role: "admin" });
    expect(promoted.role).toBe("admin");
    const demoted = await setOrgRole(w.ctx(w.users.member), { handle: "admin", role: "member" });
    expect(demoted.role).toBe("member");
  });

  it("never demotes the last admin", async () => {
    expect(
      await errorOf(() => setOrgRole(w.ctx(w.users.admin), { handle: "admin", role: "member" })),
    ).toMatchObject({ code: "invalid_value", message: "The organization needs at least one admin." });
  });

  it("unknown handle is not_found", async () => {
    expect(
      await errorOf(() => setOrgRole(w.ctx(w.users.admin), { handle: "ninguem", role: "admin" })),
    ).toMatchObject({ code: "not_found" });
  });

  it("non-admins get not_found", async () => {
    expect(
      await errorOf(() => setOrgRole(w.ctx(w.users.lead), { handle: "lead", role: "admin" })),
    ).toMatchObject({ code: "not_found" });
  });
});

describe("removePerson", () => {
  it("drops memberships, revokes sessions and tokens, keeps the user row", async () => {
    const { secret } = await createToken(w.ctx(w.users.member), { name: "t", client_label: "claude-code" });
    await createSession({ db: w.db }, { userId: w.users.member, organizationId: w.orgId });

    expect(await removePerson(w.ctx(w.users.admin), { handle: "member" })).toEqual({
      handle: "member",
      removed: true,
    });
    expect(
      await w.db.select().from(orgMember).where(eq(orgMember.userId, w.users.member)),
    ).toEqual([]);
    expect(
      await w.db.select().from(projectMember).where(eq(projectMember.userId, w.users.member)),
    ).toEqual([]);
    expect(await verifyToken({ db: w.db }, secret)).toBeNull();
    const sessions = await w.db.select().from(session).where(eq(session.userId, w.users.member));
    expect(sessions.every((s) => s.revokedAt !== null)).toBe(true);
    expect(await w.db.select().from(user).where(eq(user.id, w.users.member))).toHaveLength(1);
  });

  it("revokes the person's OAuth connections and their tokens", async () => {
    const [grant] = await w.db
      .insert(oauthGrant)
      .values({
        organizationId: w.orgId,
        userId: w.users.member,
        clientId: "client-1",
        clientName: "ChatGPT",
        clientLabel: "chatgpt",
      })
      .returning();
    await w.db.insert(oauthToken).values({
      organizationId: w.orgId,
      grantId: grant.id,
      kind: "access",
      tokenHash: "hash-access",
      resource: "https://caldo.example/mcp",
      expiresAt: new Date("2026-11-10T14:00:00.000Z"),
    });

    await removePerson(w.ctx(w.users.admin), { handle: "member" });
    const [g] = await w.db.select().from(oauthGrant).where(eq(oauthGrant.id, grant.id));
    expect(g.revokedAt).not.toBeNull();
    const tokens = await w.db.select().from(oauthToken).where(eq(oauthToken.grantId, grant.id));
    expect(tokens.every((t) => t.revokedAt !== null)).toBe(true);
  });

  it("ends access even if the person signs in again: no rights on their own cards, no new token", async () => {
    const created = await createCard(w.ctx(w.users.member), { project: "solar", title: "Card do member" });
    await removePerson(w.ctx(w.users.admin), { handle: "member" });

    // A fresh sign-in yields a new session with the same actor; the services must still refuse.
    const removed = w.ctx(w.users.member, "web");
    expect(await errorOf(() => getCard(removed, { ref: created.ref }))).toMatchObject({ code: "not_found" });
    expect(
      await errorOf(() => setStatus(removed, { ref: created.ref, status: "todo" })),
    ).toMatchObject({ code: "not_found" });
    expect((await queryCards(removed)).cards).toEqual([]);
    expect(
      await errorOf(() => createToken(removed, { name: "volta", client_label: "claude-code" })),
    ).toMatchObject({ code: "forbidden" });
  });

  it("never removes the last admin", async () => {
    expect(await errorOf(() => removePerson(w.ctx(w.users.admin), { handle: "admin" }))).toMatchObject({
      code: "invalid_value",
    });
  });

  it("non-admins get not_found", async () => {
    expect(await errorOf(() => removePerson(w.ctx(w.users.lead), { handle: "member" }))).toMatchObject({
      code: "not_found",
    });
  });
});

describe("agent state in the list", () => {
  it("shows the clients of used, unrevoked tokens, most recent first", async () => {
    await w.db.insert(identity).values({
      organizationId: w.orgId,
      userId: w.users.member,
      provider: "github",
      providerUserId: "1",
    });
    const a = await createToken(w.ctx(w.users.member), { name: "a", client_label: "chatgpt" });
    const b = await createToken(w.ctx(w.users.member), { name: "b", client_label: "claude-code" });
    await w.db
      .update(apiToken)
      .set({ lastUsedAt: new Date("2026-11-09T10:00:00Z") })
      .where(eq(apiToken.id, a.token.id));
    await w.db
      .update(apiToken)
      .set({ lastUsedAt: new Date("2026-11-10T10:00:00Z") })
      .where(eq(apiToken.id, b.token.id));
    const out = await listPeople(w.ctx(w.users.admin));
    expect(out.people.find((p) => p.person.handle === "member")!.agent).toEqual({
      state: "connected",
      clients: ["claude-code", "chatgpt"],
      last_used_at: "2026-11-10T10:00:00.000Z",
    });
  });
});
