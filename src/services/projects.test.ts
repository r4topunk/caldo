import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { ListProjectsOutput, ProjectMembershipOutput } from "@/contracts/projects";
import { project } from "@/db/schema";
import { createCard, searchCards } from "./cards";
import { ensurePersonalProject } from "./users";
import { joinProject, leaveProject, listProjects } from "./projects";
import { createWorld, errorOf, type World } from "./testing";

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

const as = (who: keyof World["users"]) => w.ctx(w.users[who]);

async function list(who: keyof World["users"]) {
  const out = await listProjects(as(who));
  expect(ListProjectsOutput.parse(out)).toEqual(out);
  return out.projects.map((p) => [p.slug, p.role, p.can_join]);
}

const makePrivate = (id: string) => w.db.update(project).set({ private: true }).where(eq(project.id, id));

describe("listProjects", () => {
  it("shows every open project to an org member, theirs first", async () => {
    expect(await list("member")).toEqual([
      ["solar", "member", false],
      ["grove", null, true],
    ]);
    expect(await list("outsider")).toEqual([
      ["grove", null, true],
      ["solar", null, true],
    ]);
  });

  it("hides a private project from non-members, not from its members or org admins", async () => {
    await makePrivate(w.projects.grove);
    expect(await list("member")).toEqual([["solar", "member", false]]);
    expect(await list("groveOnly")).toEqual([
      ["grove", "member", false],
      ["solar", null, true],
    ]);
    expect(await list("admin")).toEqual([
      ["grove", null, true],
      ["solar", null, true],
    ]);
  });

  it("leaves archived and personal projects out", async () => {
    await w.db.update(project).set({ archivedAt: new Date() }).where(eq(project.id, w.projects.grove));
    await ensurePersonalProject(w.db, { id: w.users.outsider, handle: "outsider" });
    expect(await list("outsider")).toEqual([["solar", null, true]]);
  });

  it("counts members and open cards", async () => {
    await createCard(as("member"), { project: "solar", title: "Aberto", status: "todo" });
    const out = await listProjects(as("outsider"));
    const solar = out.projects.find((p) => p.slug === "solar")!;
    expect([solar.member_count, solar.open_count, solar.private]).toEqual([4, 1, false]);
  });
});

describe("joinProject", () => {
  it("joins an open project as a member, and then reads its cards", async () => {
    await createCard(as("groveOnly"), { project: "grove", title: "Do grove", status: "todo" });
    expect((await searchCards(as("member"), { project: "grove" }).catch(() => null))?.cards ?? []).toEqual([]);

    const out = await joinProject(as("member"), { project: "GROVE" });
    expect(ProjectMembershipOutput.parse(out)).toEqual(out);
    expect([out.project.slug, out.project.role, out.project.can_join, out.project.member_count]).toEqual([
      "grove",
      "member",
      false,
      2,
    ]);
    expect((await searchCards(as("member"), { project: "grove" })).cards.map((c) => c.title)).toEqual(["Do grove"]);
  });

  it("keeps the role of someone already in the project", async () => {
    const out = await joinProject(as("lead"), { project: "solar" });
    expect(out.project.role).toBe("lead");
  });

  it("answers not_found for a private project, unless the actor is an org admin", async () => {
    await makePrivate(w.projects.grove);
    expect(await errorOf(() => joinProject(as("member"), { project: "grove" }))).toMatchObject({
      code: "not_found",
    });
    expect((await joinProject(as("admin"), { project: "grove" })).project.role).toBe("member");
  });

  it("answers not_found for an archived, unknown or personal project", async () => {
    await w.db.update(project).set({ archivedAt: new Date() }).where(eq(project.id, w.projects.grove));
    await ensurePersonalProject(w.db, { id: w.users.outsider, handle: "outsider" });
    const personal = { slug: "OUTSIDER" };
    for (const slug of ["grove", "nada", personal.slug]) {
      expect(await errorOf(() => joinProject(as("member"), { project: slug }))).toMatchObject({ code: "not_found" });
    }
    expect(await errorOf(() => joinProject(as("outsider"), { project: personal.slug }))).toMatchObject({
      code: "not_found",
    });
  });
});

describe("leaveProject", () => {
  it("leaves the project; cards owned stay readable, the rest does not", async () => {
    await createCard(as("member"), { project: "solar", title: "Meu card", status: "todo" });
    await createCard(as("lead"), { project: "solar", title: "Do lead", status: "todo" });

    const out = await leaveProject(as("member"), { project: "solar" });
    expect([out.project.role, out.project.can_join, out.project.member_count]).toEqual([null, true, 3]);
    expect((await searchCards(as("member"), {})).cards.map((c) => c.title)).toEqual(["Meu card"]);
    expect(await list("member")).toEqual([
      ["grove", null, true],
      ["solar", null, true],
    ]);
  });

  it("lets a lead leave", async () => {
    expect((await leaveProject(as("lead"), { project: "solar" })).project.role).toBeNull();
  });

  it("does nothing for a non-member, and hides a private project after leaving it", async () => {
    expect((await leaveProject(as("outsider"), { project: "solar" })).project.role).toBeNull();
    await makePrivate(w.projects.grove);
    await leaveProject(as("groveOnly"), { project: "grove" });
    expect(await list("groveOnly")).toEqual([["solar", null, true]]);
    expect(await errorOf(() => joinProject(as("groveOnly"), { project: "grove" }))).toMatchObject({
      code: "not_found",
    });
  });
});
