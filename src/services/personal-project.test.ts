import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { project, projectMember } from "@/db/schema";
import { listAdminProjects, getProjectMembers, updateProject } from "./admin/projects";
import { getCardPage } from "./card-page";
import { queryCards } from "./card-query";
import { createCard, getCard, searchCards, setStatus } from "./cards";
import { checkIn } from "./checkin";
import { logUpdate } from "./events";
import { getFeed } from "./feed";
import { getFeedByProject } from "./project-feed";
import { getPersonDay, getMyDay } from "./person-day";
import { getProjectPage } from "./project-page";
import { getSidebar } from "./sidebar";
import { createWorld, errorOf, type World } from "./testing";
import { ensurePersonalProject, PERSONAL_PROJECT_NAME } from "./users";

let w: World;
const as = (who: keyof World["users"]) => w.ctx(w.users[who]);
const NOT_FOUND = expect.objectContaining({ code: "not_found" });

beforeEach(async () => {
  w = await createWorld(); // member belongs to solar; admin is org admin with no membership
  await ensurePersonalProject(w.db, { id: w.users.member, handle: "member" });
  await createCard(as("member"), { project: "member", title: "Segredo pessoal", status: "doing", done_when: "pronto" });
});

describe("ensurePersonalProject", () => {
  it("creates one project per person, led by them, named after the handle; idempotent", async () => {
    const id = await ensurePersonalProject(w.db, { id: w.users.member, handle: "member" });
    const rows = await w.db.select().from(project).where(eq(project.personalOwnerId, w.users.member));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id, slug: "MEMBER", name: PERSONAL_PROJECT_NAME });
    const members = await w.db.select().from(projectMember).where(eq(projectMember.projectId, rows[0].id));
    expect(members).toMatchObject([{ userId: w.users.member, role: "lead" }]);
  });

  it("picks a free slug when the handle is taken by a project", async () => {
    await w.db.insert(project).values({ organizationId: w.orgId, slug: "LEAD", name: "Lead" });
    await ensurePersonalProject(w.db, { id: w.users.lead, handle: "lead" });
    const [row] = await w.db.select().from(project).where(eq(project.personalOwnerId, w.users.lead));
    expect(row.slug).toBe("LEAD2");
  });

  it("does nothing for someone outside the organization", async () => {
    const { user } = await import("@/db/schema");
    const [stranger] = await w.db
      .insert(user)
      .values({ organizationId: w.orgId, handle: "stranger", displayName: "Stranger" })
      .returning();
    expect(await ensurePersonalProject(w.db, stranger)).toBeNull();
  });
});

describe("the owner", () => {
  it("works on the personal project like on any card they own", async () => {
    expect((await getSidebar(as("member"))).projects.map((p) => p.slug)).toContain("MEMBER");
    expect((await getCard(as("member"), { ref: "MEMBER-1" })).card.title).toBe("Segredo pessoal");
    await logUpdate(as("member"), { ref: "MEMBER-1", text: "avancei" });
    await setStatus(as("member"), { ref: "MEMBER-1", status: "done", evidence: "feito", size: "small" });
    expect((await searchCards(as("member"), { query: "Segredo" })).cards).toHaveLength(1);
    expect((await getFeed(as("member"))).events.length).toBeGreaterThan(0);
  });

  it("sees their personal cards in check-in", async () => {
    const out = await checkIn(as("member"));
    expect(JSON.stringify(out)).toContain("MEMBER-1");
  });

  it("cannot add anyone to it", async () => {
    expect(await errorOf(() => getProjectMembers(as("member"), { slug: "member" }))).toEqual(
      expect.objectContaining({ code: "forbidden" }),
    );
  });

  it("cannot give a card of it to someone else", async () => {
    expect(
      await errorOf(() => createCard(as("member"), { project: "member", title: "Para o lead", owner: "lead" })),
    ).toEqual(expect.objectContaining({ code: "forbidden" }));
  });
});

describe("everyone else, org admin included", () => {
  for (const who of ["admin", "lead", "other"] as const) {
    it(`${who} does not see the project or its cards anywhere`, async () => {
      const ctx = as(who);
      expect((await getSidebar(ctx)).projects.map((p) => p.slug)).not.toContain("MEMBER");
      expect((await searchCards(ctx, { query: "Segredo" })).cards).toEqual([]);
      expect(JSON.stringify(await queryCards(ctx, { status: "all" }))).not.toContain("Segredo");
      expect(JSON.stringify(await getFeed(ctx))).not.toContain("Segredo");
      expect(JSON.stringify(await getFeedByProject(ctx, {}))).not.toContain("Segredo");
      expect(JSON.stringify(await getPersonDay(ctx, { handle: "member" }))).not.toContain("Segredo");
      expect(JSON.stringify(await getMyDay(ctx))).not.toContain("Segredo");

      expect(await errorOf(() => getCard(ctx, { ref: "MEMBER-1" }))).toEqual(NOT_FOUND);
      expect(await errorOf(() => getCardPage(ctx, { ref: "MEMBER-1" }))).toEqual(NOT_FOUND);
      expect(await errorOf(() => getProjectPage(ctx, { slug: "member" }))).toEqual(NOT_FOUND);
      expect(await errorOf(() => logUpdate(ctx, { ref: "MEMBER-1", text: "x" }))).toEqual(NOT_FOUND);
      expect(await errorOf(() => createCard(ctx, { project: "member", title: "x" }))).toEqual(NOT_FOUND);
      expect(await errorOf(() => queryCards(ctx, { project: "member" }))).toEqual(NOT_FOUND);
    });
  }

  it("the org admin cannot manage it from Administração", async () => {
    const admin = as("admin");
    expect((await listAdminProjects(admin)).projects.map((p) => p.slug)).not.toContain("MEMBER");
    expect(await errorOf(() => getProjectMembers(admin, { slug: "member" }))).toEqual(NOT_FOUND);
    expect(await errorOf(() => updateProject(admin, { slug: "member", archived: true }))).toEqual(NOT_FOUND);
  });
});
