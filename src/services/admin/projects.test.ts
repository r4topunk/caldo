import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { ListAdminProjectsOutput, ProjectMembersOutput, SetProjectMemberInput } from "@/contracts";
import { project } from "@/db/schema";
import { createCard } from "../cards";
import { createWorld, errorOf, type World } from "../testing";
import {
  createProject,
  getProjectMembers,
  listAdminProjects,
  removeProjectMember,
  setProjectMember,
  updateProject,
} from "./projects";

let w: World;

beforeEach(async () => {
  w = await createWorld();
});

describe("listAdminProjects", () => {
  it("org admin gets every project with leads, member and open counts", async () => {
    await createCard(w.ctx(w.users.member), { project: "solar", title: "Card aberto" });
    const out = ListAdminProjectsOutput.parse(await listAdminProjects(w.ctx(w.users.admin)));
    expect(out.can_manage_org).toBe(true);
    expect(out.projects.map((p) => p.slug)).toEqual(["grove", "solar"]);
    const solar = out.projects.find((p) => p.slug === "solar")!;
    expect(solar).toMatchObject({ member_count: 4, open_count: 1, has_cards: true, archived: false });
    expect(solar.leads.map((l) => l.handle)).toEqual(["lead"]);
  });

  it("archived projects come last", async () => {
    await w.db.update(project).set({ archivedAt: new Date() }).where(eq(project.id, w.projects.grove));
    const out = await listAdminProjects(w.ctx(w.users.admin));
    expect(out.projects.map((p) => [p.slug, p.archived])).toEqual([
      ["solar", false],
      ["grove", true],
    ]);
  });

  it("a lead gets only the projects they lead, without org management", async () => {
    const out = await listAdminProjects(w.ctx(w.users.lead));
    expect(out.can_manage_org).toBe(false);
    expect(out.projects.map((p) => p.slug)).toEqual(["solar"]);
  });

  it.each(["member", "viewer", "outsider", "groveOnly"] as const)("%s gets not_found", async (who) => {
    expect(await errorOf(() => listAdminProjects(w.ctx(w.users[who])))).toMatchObject({ code: "not_found" });
  });
});

describe("createProject", () => {
  it("creates with an upper case slug used in card refs", async () => {
    const created = await createProject(w.ctx(w.users.admin), { slug: "BIRCH", name: "BIRCH" });
    expect(created).toMatchObject({ slug: "BIRCH", member_count: 0, has_cards: false });
    await setProjectMember(w.ctx(w.users.admin), { slug: "birch", handle: "member", role: "member" });
    const c = await createCard(w.ctx(w.users.member), { project: "birch", title: "Primeiro card" });
    expect(c.ref).toBe("BIRCH-1");
  });

  it("refuses a slug in use, case-insensitively", async () => {
    expect(
      await errorOf(() => createProject(w.ctx(w.users.admin), { slug: "SOLAR", name: "Outra" })),
    ).toMatchObject({ code: "invalid_value", message: "A project with the slug SOLAR already exists." });
  });

  it("leads cannot create projects", async () => {
    expect(
      await errorOf(() => createProject(w.ctx(w.users.lead), { slug: "NOVO", name: "Novo" })),
    ).toMatchObject({ code: "not_found" });
  });
});

describe("updateProject", () => {
  it("renames, sets the icon, archives and unarchives", async () => {
    const ctx = w.ctx(w.users.admin);
    const renamed = await updateProject(ctx, {
      slug: "grove",
      name: "Grove DAO",
      icon_url: "https://example.com/g.png",
    });
    expect(renamed).toMatchObject({ name: "Grove DAO", icon_url: "https://example.com/g.png" });
    expect((await updateProject(ctx, { slug: "grove", archived: true })).archived).toBe(true);
    expect((await updateProject(ctx, { slug: "grove", archived: false })).archived).toBe(false);
    expect((await updateProject(ctx, { slug: "grove", icon_url: null })).icon_url).toBeNull();
  });

  it("makes a project private and open again", async () => {
    const ctx = w.ctx(w.users.admin);
    expect((await updateProject(ctx, { slug: "grove" })).private).toBe(false);
    expect((await updateProject(ctx, { slug: "grove", private: true })).private).toBe(true);
    expect((await updateProject(ctx, { slug: "grove", private: false })).private).toBe(false);
  });

  it("changes the slug while the project has no cards", async () => {
    const out = await updateProject(w.ctx(w.users.admin), { slug: "grove", new_slug: "GROVE" });
    expect(out.slug).toBe("GROVE");
  });

  it("keeps the slug once the project has cards", async () => {
    await createCard(w.ctx(w.users.member), { project: "solar", title: "Card aberto" });
    expect(
      await errorOf(() => updateProject(w.ctx(w.users.admin), { slug: "solar", new_slug: "SOUP" })),
    ).toMatchObject({ code: "invalid_value" });
  });

  it("refuses a new slug in use", async () => {
    expect(
      await errorOf(() => updateProject(w.ctx(w.users.admin), { slug: "grove", new_slug: "SOLAR" })),
    ).toMatchObject({ code: "invalid_value" });
  });

  it("leads cannot rename", async () => {
    expect(
      await errorOf(() => updateProject(w.ctx(w.users.lead), { slug: "solar", name: "X" })),
    ).toMatchObject({ code: "not_found" });
  });
});

describe("project members", () => {
  it("a lead lists members by role and the org people not in the project", async () => {
    const out = ProjectMembersOutput.parse(await getProjectMembers(w.ctx(w.users.lead), { slug: "solar" }));
    expect(out.members.map((m) => [m.person.handle, m.role])).toEqual([
      ["lead", "lead"],
      ["member", "member"],
      ["other", "member"],
      ["viewer", "viewer"],
    ]);
    expect(out.candidates.map((p) => p.handle)).toEqual(["admin", "groveonly", "outsider"]);
  });

  it("a lead adds a person and changes a role", async () => {
    const ctx = w.ctx(w.users.lead);
    await setProjectMember(ctx, { slug: "solar", handle: "outsider", role: "viewer" });
    const out = await setProjectMember(ctx, SetProjectMemberInput.parse({ slug: "solar", handle: "@viewer", role: "member" }));
    const roles = Object.fromEntries(out.members.map((m) => [m.person.handle, m.role]));
    expect(roles).toMatchObject({ outsider: "viewer", viewer: "member" });
  });

  it("a lead removes a member", async () => {
    expect(await removeProjectMember(w.ctx(w.users.lead), { slug: "solar", handle: "other" })).toEqual({
      slug: "solar",
      handle: "other",
      removed: true,
    });
    const out = await getProjectMembers(w.ctx(w.users.admin), { slug: "solar" });
    expect(out.members.map((m) => m.person.handle)).not.toContain("other");
  });

  it("removing someone not in the project is not_found", async () => {
    expect(
      await errorOf(() => removeProjectMember(w.ctx(w.users.admin), { slug: "solar", handle: "outsider" })),
    ).toMatchObject({ code: "not_found" });
  });

  it("only org members can be added", async () => {
    expect(
      await errorOf(() => setProjectMember(w.ctx(w.users.admin), { slug: "solar", handle: "ninguem", role: "member" })),
    ).toMatchObject({ code: "not_found" });
  });

  it("org admin manages any project", async () => {
    const out = await setProjectMember(w.ctx(w.users.admin), { slug: "grove", handle: "lead", role: "lead" });
    expect(out.project.leads.map((l) => l.handle)).toEqual(["lead"]);
  });

  it("a project member is forbidden; a lead of another project and an outsider get not_found", async () => {
    expect(await errorOf(() => getProjectMembers(w.ctx(w.users.member), { slug: "solar" }))).toMatchObject({
      code: "forbidden",
    });
    expect(await errorOf(() => getProjectMembers(w.ctx(w.users.lead), { slug: "grove" }))).toMatchObject({
      code: "not_found",
    });
    expect(
      await errorOf(() => setProjectMember(w.ctx(w.users.outsider), { slug: "solar", handle: "outsider", role: "lead" })),
    ).toMatchObject({ code: "not_found" });
  });
});
