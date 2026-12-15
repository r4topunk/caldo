/**
 * Projects and project members (A6). Org admins create, rename, archive and set icons
 * (`manage_org`); project leads and org admins manage members and roles (`manage_project_members`).
 */
import { and, asc, count, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import type {
  AdminProject,
  CreateProjectInput,
  ListAdminProjectsOutput,
  ProjectMembersInput,
  ProjectMembersOutput,
  RemoveProjectMemberInput,
  SetProjectMemberInput,
  UpdateProjectInput,
} from "@/contracts/admin";
import { card, orgMember, project, projectMember, user, type Project } from "@/db/schema";
import type { Db } from "@/db/types";
import { authorize } from "@/domain/can";
import { invalidValue, notFound } from "@/domain/errors";
import {
  type Access,
  type Ctx,
  findProject,
  isOrgAdmin,
  loadAccess,
  nowOf,
  resourceFor,
  toPerson,
  toProjectRef,
} from "../context";
import { OPEN_STATUSES } from "@/domain/open-card";
import { requireOrgAdmin } from "./access";

const ROLE_ORDER = { lead: 0, member: 1, viewer: 2 } as const;

/** Leads, member count, open and total card counts for the given projects. */
async function summarize(db: Db, rows: Project[]): Promise<AdminProject[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((p) => p.id);
  const members = await db
    .select({
      projectId: projectMember.projectId,
      role: projectMember.role,
      handle: user.handle,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      kind: user.kind,
    })
    .from(projectMember)
    .innerJoin(user, eq(user.id, projectMember.userId))
    .where(inArray(projectMember.projectId, ids))
    .orderBy(asc(sql`lower(${user.handle})`));
  const cards = await db
    .select({
      projectId: card.projectId,
      total: count(),
      open: sql<number>`count(*) filter (where ${inArray(card.status, [...OPEN_STATUSES])})`,
    })
    .from(card)
    .where(inArray(card.projectId, ids))
    .groupBy(card.projectId);
  const cardsBy = new Map(cards.map((c) => [c.projectId, c]));

  return rows.map((p) => {
    const mine = members.filter((m) => m.projectId === p.id);
    const c = cardsBy.get(p.id);
    return {
      ...toProjectRef(p),
      archived: p.archivedAt !== null,
      private: p.private,
      leads: mine.filter((m) => m.role === "lead").map(toPerson),
      member_count: mine.length,
      open_count: Number(c?.open ?? 0),
      has_cards: Number(c?.total ?? 0) > 0,
    };
  });
}

async function summaryOf(db: Db, p: Project): Promise<AdminProject> {
  const [s] = await summarize(db, [p]);
  return s;
}

/**
 * Projects the actor manages: every project for an org admin, the ones they lead otherwise.
 * Personal projects are nobody's to manage and never listed.
 */
export async function listAdminProjects(ctx: Ctx): Promise<ListAdminProjectsOutput> {
  const access = await loadAccess(ctx);
  const admin = isOrgAdmin(access);
  const led = [...access.projectRoles]
    .filter(([id, role]) => role === "lead" && !access.personalOwners.has(id))
    .map(([id]) => id);
  if (!admin && led.length === 0) throw notFound("Page not found.");
  const rows = await ctx.db
    .select()
    .from(project)
    .where(
      and(
        eq(project.organizationId, access.org.id),
        isNull(project.personalOwnerId),
        admin ? undefined : inArray(project.id, led),
      ),
    )
    .orderBy(sql`${project.archivedAt} is not null`, asc(sql`lower(${project.name})`));
  return { projects: await summarize(ctx.db, rows), can_manage_org: admin };
}

async function slugTaken(ctx: Ctx, slug: string, exceptId?: string): Promise<boolean> {
  const [row] = await ctx.db
    .select({ id: project.id })
    .from(project)
    .where(
      and(
        eq(project.organizationId, ctx.actor.organizationId),
        sql`lower(${project.slug}) = lower(${slug})`,
        exceptId ? sql`${project.id} <> ${exceptId}` : undefined,
      ),
    );
  return !!row;
}

const slugInUse = (slug: string) => invalidValue(`A project with the slug ${slug} already exists.`);

export async function createProject(ctx: Ctx, input: CreateProjectInput): Promise<AdminProject> {
  const access = await requireOrgAdmin(ctx);
  if (await slugTaken(ctx, input.slug)) throw slugInUse(input.slug);
  const [row] = await ctx.db
    .insert(project)
    .values({ organizationId: access.org.id, slug: input.slug, name: input.name })
    .returning();
  return summaryOf(ctx.db, row);
}

/** Rename, change the slug (only while there are no cards), set the icon, archive or unarchive, make private or open. */
export async function updateProject(ctx: Ctx, input: UpdateProjectInput): Promise<AdminProject> {
  await requireOrgAdmin(ctx);
  const current = await findProject(ctx, input.slug);
  const patch: Partial<Pick<Project, "name" | "slug" | "iconUrl" | "archivedAt" | "private">> = {};
  if (input.name !== undefined && input.name !== current.name) patch.name = input.name;
  if (input.new_slug !== undefined && input.new_slug !== current.slug) {
    const [has] = await ctx.db.select({ id: card.id }).from(card).where(eq(card.projectId, current.id)).limit(1);
    if (has) {
      throw invalidValue("The slug cannot change once the project has cards: it is in the refs.");
    }
    if (await slugTaken(ctx, input.new_slug, current.id)) throw slugInUse(input.new_slug);
    patch.slug = input.new_slug;
  }
  if (input.icon_url !== undefined) patch.iconUrl = input.icon_url;
  if (input.archived !== undefined && input.archived !== (current.archivedAt !== null)) {
    patch.archivedAt = input.archived ? nowOf(ctx) : null;
  }
  if (input.private !== undefined && input.private !== current.private) patch.private = input.private;
  if (Object.keys(patch).length === 0) return summaryOf(ctx.db, current);
  const [row] = await ctx.db.update(project).set(patch).where(eq(project.id, current.id)).returning();
  return summaryOf(ctx.db, row);
}

/** The project, checked for `manage_project_members` (lead or org admin). */
async function managedProject(ctx: Ctx, slug: string): Promise<{ access: Access; project: Project }> {
  const access = await loadAccess(ctx);
  const p = await findProject(ctx, slug);
  authorize(access.actor, "manage_project_members", resourceFor(access, p.id));
  return { access, project: p };
}

export async function getProjectMembers(ctx: Ctx, input: ProjectMembersInput): Promise<ProjectMembersOutput> {
  const { access, project: p } = await managedProject(ctx, input.slug);
  const rows = await ctx.db
    .select({ id: user.id, handle: user.handle, displayName: user.displayName, avatarUrl: user.avatarUrl, kind: user.kind, role: projectMember.role })
    .from(projectMember)
    .innerJoin(user, eq(user.id, projectMember.userId))
    .where(eq(projectMember.projectId, p.id));
  rows.sort(
    (a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.handle.toLowerCase().localeCompare(b.handle.toLowerCase()),
  );
  const inProject = rows.map((r) => r.id);
  const candidates = await ctx.db
    .select({ handle: user.handle, displayName: user.displayName, avatarUrl: user.avatarUrl, kind: user.kind })
    .from(orgMember)
    .innerJoin(user, eq(user.id, orgMember.userId))
    .where(
      and(
        eq(orgMember.organizationId, access.org.id),
        inProject.length > 0 ? notInArray(orgMember.userId, inProject) : undefined,
      ),
    )
    .orderBy(asc(sql`lower(${user.handle})`));
  return {
    project: await summaryOf(ctx.db, p),
    members: rows.map((r) => ({ person: toPerson(r), role: r.role })),
    candidates: candidates.map(toPerson),
  };
}

/** Adds an org member to the project with a role, or changes their role. */
export async function setProjectMember(ctx: Ctx, input: SetProjectMemberInput): Promise<ProjectMembersOutput> {
  const { access, project: p } = await managedProject(ctx, input.slug);
  const [target] = await ctx.db
    .select({ id: user.id })
    .from(orgMember)
    .innerJoin(user, eq(user.id, orgMember.userId))
    .where(and(eq(orgMember.organizationId, access.org.id), sql`lower(${user.handle}) = lower(${input.handle})`));
  if (!target) throw notFound(`Person not found: @${input.handle}.`);
  await ctx.db
    .insert(projectMember)
    .values({ organizationId: access.org.id, projectId: p.id, userId: target.id, role: input.role })
    .onConflictDoUpdate({ target: [projectMember.projectId, projectMember.userId], set: { role: input.role } });
  return getProjectMembers(ctx, { slug: p.slug });
}

export async function removeProjectMember(
  ctx: Ctx,
  input: RemoveProjectMemberInput,
): Promise<{ slug: string; handle: string; removed: true }> {
  const { project: p } = await managedProject(ctx, input.slug);
  const [target] = await ctx.db
    .select({ id: user.id, handle: user.handle })
    .from(projectMember)
    .innerJoin(user, eq(user.id, projectMember.userId))
    .where(and(eq(projectMember.projectId, p.id), sql`lower(${user.handle}) = lower(${input.handle})`));
  if (!target) throw notFound(`@${input.handle} is not in project ${p.name}.`);
  await ctx.db
    .delete(projectMember)
    .where(and(eq(projectMember.projectId, p.id), eq(projectMember.userId, target.id)));
  return { slug: p.slug, handle: target.handle, removed: true };
}
