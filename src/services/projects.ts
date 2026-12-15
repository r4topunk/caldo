/**
 * Project directory (CALDO-48): the projects a person can see, and joining or leaving them alone.
 * Visibility and self-join follow `canSeeInDirectory` / `canJoinProject` (domain/can.ts): open
 * projects for every org member, private ones only for their members and org admins.
 */
import { and, asc, count, eq, inArray, isNull, sql } from "drizzle-orm";
import type {
  DirectoryProject,
  JoinProjectInput,
  LeaveProjectInput,
  ListProjectsOutput,
  ProjectMembershipOutput,
} from "@/contracts/projects";
import { card, project, projectMember, type Project } from "@/db/schema";
import { type Actor as DomainActor, canJoinProject, canSeeInDirectory, type ProjectRole } from "@/domain/can";
import { notFound } from "@/domain/errors";
import { OPEN_STATUSES } from "@/domain/open-card";
import { type Ctx, loadAccess, toProjectRef } from "./context";

const notInDirectory = (slug: string) => notFound(`Project not found: ${slug}.`);

function directoryFacts(p: Project, role: ProjectRole | null) {
  return { projectRole: role, private: p.private, archived: p.archivedAt !== null, personalOwnerId: p.personalOwnerId };
}

/** Member and open-card counts, then the directory row of each project. */
async function toDirectory(
  ctx: Ctx,
  actor: DomainActor,
  rows: { project: Project; role: ProjectRole | null }[],
): Promise<DirectoryProject[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.project.id);
  const members = await ctx.db
    .select({ projectId: projectMember.projectId, n: count() })
    .from(projectMember)
    .where(inArray(projectMember.projectId, ids))
    .groupBy(projectMember.projectId);
  const open = await ctx.db
    .select({ projectId: card.projectId, n: count() })
    .from(card)
    .where(and(inArray(card.projectId, ids), inArray(card.status, [...OPEN_STATUSES])))
    .groupBy(card.projectId);
  const membersBy = new Map(members.map((m) => [m.projectId, Number(m.n)]));
  const openBy = new Map(open.map((o) => [o.projectId, Number(o.n)]));
  return rows.map(({ project: p, role }) => ({
    ...toProjectRef(p),
    private: p.private,
    role,
    can_join: canJoinProject(actor, directoryFacts(p, role)),
    member_count: membersBy.get(p.id) ?? 0,
    open_count: openBy.get(p.id) ?? 0,
  }));
}

/** Projects the actor can see: theirs first, then the ones they can join, each group by name. */
export async function listProjects(ctx: Ctx): Promise<ListProjectsOutput> {
  const access = await loadAccess(ctx);
  const rows = await ctx.db
    .select()
    .from(project)
    .where(
      and(
        eq(project.organizationId, access.org.id),
        isNull(project.personalOwnerId),
        isNull(project.archivedAt),
      ),
    )
    .orderBy(asc(sql`lower(${project.name})`));
  const visible = rows
    .map((p) => ({ project: p, role: access.projectRoles.get(p.id) ?? null }))
    .filter(({ project: p, role }) => canSeeInDirectory(access.actor, directoryFacts(p, role)));
  const mine = visible.filter((r) => r.role !== null);
  const others = visible.filter((r) => r.role === null);
  return { projects: await toDirectory(ctx, access.actor, [...mine, ...others]) };
}

/** The project by slug as the actor's directory sees it, or `not_found`. */
async function directoryProject(ctx: Ctx, slug: string) {
  const access = await loadAccess(ctx);
  const [p] = await ctx.db
    .select()
    .from(project)
    .where(and(eq(project.organizationId, access.org.id), sql`lower(${project.slug}) = lower(${slug})`));
  const role = p ? (access.projectRoles.get(p.id) ?? null) : null;
  if (!p || !canSeeInDirectory(access.actor, directoryFacts(p, role))) throw notInDirectory(slug);
  return { access, project: p, role };
}

/**
 * Joins an open project as a member (org admins: any listed project). Already a member: nothing
 * changes. A private project the actor does not belong to is `not_found`, as if it did not exist.
 */
export async function joinProject(ctx: Ctx, input: JoinProjectInput): Promise<ProjectMembershipOutput> {
  const { access, project: p, role } = await directoryProject(ctx, input.project);
  if (role !== null) return { project: (await toDirectory(ctx, access.actor, [{ project: p, role }]))[0] };
  if (!canJoinProject(access.actor, directoryFacts(p, role))) throw notInDirectory(input.project);
  await ctx.db
    .insert(projectMember)
    .values({ organizationId: access.org.id, projectId: p.id, userId: ctx.actor.userId, role: "member" })
    .onConflictDoNothing();
  return { project: (await toDirectory(ctx, access.actor, [{ project: p, role: "member" }]))[0] };
}

/**
 * Leaves a project, whatever the role (a lead too). Cards stay; the person keeps reading the ones
 * they own or requested. Not a member: nothing changes.
 */
export async function leaveProject(ctx: Ctx, input: LeaveProjectInput): Promise<ProjectMembershipOutput> {
  const { access, project: p, role } = await directoryProject(ctx, input.project);
  if (role !== null) {
    await ctx.db
      .delete(projectMember)
      .where(and(eq(projectMember.projectId, p.id), eq(projectMember.userId, ctx.actor.userId)));
  }
  return { project: (await toDirectory(ctx, access.actor, [{ project: p, role: null }]))[0] };
}
