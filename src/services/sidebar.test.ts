import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { SidebarResponse } from "@/contracts";
import { oauthGrant, oauthToken, project } from "@/db/schema";
import { createCard, setStatus } from "./cards";
import { getSidebar } from "./sidebar";
import { createWorld, type World } from "./testing";
import { createToken, revokeToken, verifyToken } from "./tokens";

let w: World;
beforeEach(async () => {
  w = await createWorld(); // Tuesday 2026-11-10 10:00 in São Paulo
});

const as = (who: keyof World["users"]) => w.ctx(w.users[who]);

async function sidebar(who: keyof World["users"]) {
  const out = await getSidebar(as(who));
  expect(SidebarResponse.parse(out)).toEqual(out);
  return out;
}

describe("getSidebar", () => {
  it("lists the member's projects with open counts, done and discarded left out", async () => {
    await createCard(as("member"), { project: "solar", title: "Aberto um" });
    await createCard(as("member"), { project: "solar", title: "Aberto dois", status: "todo" });
    await createCard(as("member"), { project: "solar", title: "Vai fechar", status: "todo" });
    await setStatus(as("member"), { ref: "SOLAR-3", status: "discarded", reason: "duplicado" });
    await createCard(as("groveOnly"), { project: "grove", title: "Do grove" });

    const out = await sidebar("member");
    expect(out.viewer.handle).toBe("member");
    expect(out.organization).toEqual({ slug: "solar", name: "SOLAR" });
    expect(out.is_admin).toBe(false);
    expect(out.projects.map((p) => [p.slug, p.open_count])).toEqual([["solar", 2]]);
    expect(out.open_count).toBe(2);
  });

  it("gives an org admin every project, by name, and leaves archived ones out", async () => {
    await createCard(as("groveOnly"), { project: "grove", title: "Do grove" });
    const out = await sidebar("admin");
    expect(out.is_admin).toBe(true);
    expect(out.projects.map((p) => [p.slug, p.open_count])).toEqual([
      ["grove", 1],
      ["solar", 0],
    ]);

    await w.db.update(project).set({ archivedAt: new Date() }).where(eq(project.id, w.projects.grove));
    expect((await sidebar("admin")).projects.map((p) => p.slug)).toEqual(["solar"]);
  });

  it("gives a person with no project an empty list", async () => {
    const out = await sidebar("outsider");
    expect(out.projects).toEqual([]);
    expect(out.open_count).toBe(0);
  });

  it("counts the attention queue", async () => {
    await createCard(as("lead"), { project: "solar", title: "Pedido ao member", owner: "member" });
    expect((await sidebar("member")).attention_count).toBe(1);
    expect((await sidebar("lead")).attention_count).toBe(0);
  });

  it("reports the most recently used, unrevoked token as the agent", async () => {
    expect((await sidebar("member")).agent).toBeNull();

    const a = await createToken(as("member"), { name: "laptop", client_label: "claude-code" });
    const b = await createToken(as("member"), { name: "browser", client_label: "chatgpt" });
    expect((await sidebar("member")).agent).toBeNull(); // created, never used

    await verifyToken({ db: w.db, now: new Date("2026-11-09T12:00:00.000Z") }, a.secret);
    await verifyToken({ db: w.db, now: new Date("2026-11-10T12:00:00.000Z") }, b.secret);
    expect((await sidebar("member")).agent).toEqual({
      client_label: "chatgpt",
      last_used_at: "2026-11-10T12:00:00.000Z",
    });
    expect((await sidebar("lead")).agent).toBeNull(); // someone else's token

    await revokeToken(as("member"), { id: b.token.id });
    expect((await sidebar("member")).agent?.client_label).toBe("claude-code");
  });

  it("counts an OAuth connection as the agent, against tokens, by latest use", async () => {
    const t = await createToken(as("member"), { name: "laptop", client_label: "claude-code" });
    await verifyToken({ db: w.db, now: new Date("2026-11-09T12:00:00.000Z") }, t.secret);
    const [grant] = await w.db
      .insert(oauthGrant)
      .values({
        organizationId: w.orgId,
        userId: w.users.member,
        clientId: "https://chatgpt.example/client",
        clientName: "ChatGPT",
        clientLabel: "chatgpt",
        lastUsedAt: new Date("2026-11-10T12:00:00.000Z"),
      })
      .returning();
    await w.db.insert(oauthToken).values({
      organizationId: w.orgId,
      grantId: grant.id,
      kind: "refresh",
      tokenHash: "hash-refresh",
      resource: "https://caldo.example/mcp",
      expiresAt: new Date("2026-12-10T13:00:00.000Z"),
    });
    expect((await sidebar("member")).agent).toEqual({
      client_label: "chatgpt",
      last_used_at: "2026-11-10T12:00:00.000Z",
    });

    await w.db.update(oauthGrant).set({ revokedAt: new Date() }).where(eq(oauthGrant.id, grant.id));
    expect((await sidebar("member")).agent?.client_label).toBe("claude-code");
  });
});
