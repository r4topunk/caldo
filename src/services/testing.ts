/** Test fixtures for service tests (PGlite with the real migrations). Not used at runtime. */
import { createTestDb, type TestDb } from "@/db/testing";
import { organization, orgMember, project, projectMember, user } from "@/db/schema";
import type { OrgRole, ProjectRole } from "@/db/schema";
import type { Ctx } from "./context";

export type Clock = { t: Date; set(iso: string): void };

export type World = {
  db: TestDb;
  orgId: string;
  projects: { solar: string; grove: string };
  users: Record<
    "admin" | "lead" | "member" | "other" | "viewer" | "outsider" | "groveOnly",
    string
  >;
  clock: Clock;
  ctx(userId: string, client?: string): Ctx;
};

/**
 * Org `solar` (America/Sao_Paulo, stale_days 3) with projects `solar` and `grove`.
 * solar: lead=lead, member=member, other=member, viewer=viewer. grove: groveOnly=member.
 * admin is org admin with no project membership; outsider is an org member with no project.
 * The clock starts on Tuesday 2026-11-10 10:00 in São Paulo (13:00 UTC).
 */
export async function createWorld(): Promise<World> {
  const db = await createTestDb();
  const [org] = await db
    .insert(organization)
    .values({ slug: "solar", name: "SOLAR" })
    .returning();

  const handles = ["admin", "lead", "member", "other", "viewer", "outsider", "groveOnly"] as const;
  const users = {} as World["users"];
  for (const handle of handles) {
    const [row] = await db
      .insert(user)
      .values({ organizationId: org.id, handle: handle.toLowerCase(), displayName: handle })
      .returning();
    users[handle] = row.id;
    const role: OrgRole = handle === "admin" ? "admin" : "member";
    await db.insert(orgMember).values({ organizationId: org.id, userId: row.id, role });
  }

  const [solar] = await db
    .insert(project)
    .values({ organizationId: org.id, slug: "solar", name: "SOLAR" })
    .returning();
  const [grove] = await db
    .insert(project)
    .values({ organizationId: org.id, slug: "grove", name: "Grove" })
    .returning();

  const memberships: [string, string, ProjectRole][] = [
    [solar.id, users.lead, "lead"],
    [solar.id, users.member, "member"],
    [solar.id, users.other, "member"],
    [solar.id, users.viewer, "viewer"],
    [grove.id, users.groveOnly, "member"],
  ];
  for (const [projectId, userId, role] of memberships) {
    await db.insert(projectMember).values({ organizationId: org.id, projectId, userId, role });
  }

  const clock: Clock = {
    t: new Date("2026-11-10T13:00:00.000Z"),
    set(iso: string) {
      this.t = new Date(iso);
    },
  };

  return {
    db,
    orgId: org.id,
    projects: { solar: solar.id, grove: grove.id },
    users,
    clock,
    ctx: (userId, client = "claude-code") => ({
      db,
      actor: { userId, organizationId: org.id, client },
      now: () => clock.t,
    }),
  };
}

/** Runs `fn` and returns the thrown error's JSON body (fails when nothing is thrown). */
export async function errorOf(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (error) {
    return (error as { toJSON?: () => unknown }).toJSON?.() ?? error;
  }
  throw new Error("expected an error");
}
