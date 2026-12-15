/**
 * People of the organization (A6): list with org role, project roles and agent state (A7), add by
 * GitHub handle before the first login, set the org role, remove from the organization. Agent members
 * (`user.kind = "agent"`, services/admin/agents.ts) are listed, re-roled and removed here like people.
 * Org admins only.
 */
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { AddPersonInput, AdminPerson, ListPeopleOutput, RemovePersonInput, SetOrgRoleInput } from "@/contracts/admin";
import { apiToken, oauthGrant, oauthToken, orgMember, project, projectMember, session, user } from "@/db/schema";
import type { Db } from "@/db/types";
import { invalidValue, notFound } from "@/domain/errors";
import { type Ctx, findProject, nowOf, toPerson, toProjectRef } from "../context";
import { requireOrgAdmin } from "./access";
import { agentStates } from "./agent-state";

const PROJECT_ROLE_ORDER = { lead: 0, member: 1, viewer: 2 } as const;

/** Org members with their project roles (projects not archived) and agent state, admins first. */
async function loadPeople(
  db: Db,
  organizationId: string,
  now: Date,
  userIds?: string[],
): Promise<AdminPerson[]> {
  const rows = await db
    .select({
      id: user.id,
      handle: user.handle,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      kind: user.kind,
      role: orgMember.role,
    })
    .from(orgMember)
    .innerJoin(user, eq(user.id, orgMember.userId))
    .where(
      and(
        eq(orgMember.organizationId, organizationId),
        userIds ? inArray(orgMember.userId, userIds) : undefined,
      ),
    )
    .orderBy(asc(orgMember.role), asc(sql`lower(${user.handle})`));
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);

  const memberships = await db
    .select({ userId: projectMember.userId, role: projectMember.role, project })
    .from(projectMember)
    .innerJoin(project, eq(project.id, projectMember.projectId))
    .where(
      and(
        eq(projectMember.organizationId, organizationId),
        inArray(projectMember.userId, ids),
        isNull(project.archivedAt),
        isNull(project.personalOwnerId),
      ),
    )
    .orderBy(asc(sql`lower(${project.name})`));
  const byUser = new Map<string, AdminPerson["projects"]>();
  for (const m of memberships) {
    const list = byUser.get(m.userId) ?? [];
    list.push({ project: toProjectRef(m.project), role: m.role });
    byUser.set(m.userId, list);
  }
  for (const list of byUser.values()) {
    list.sort((a, b) => PROJECT_ROLE_ORDER[a.role] - PROJECT_ROLE_ORDER[b.role]);
  }

  const agents = await agentStates(db, organizationId, ids, now);
  return rows.map((r) => ({
    person: toPerson(r),
    role: r.role,
    projects: byUser.get(r.id) ?? [],
    agent: agents.get(r.id)!,
  }));
}

/** An org member by handle (case-insensitive), or `not_found`. */
export async function findMember(db: Db, organizationId: string, handle: string) {
  const [row] = await db
    .select({ id: user.id, handle: user.handle, kind: user.kind, role: orgMember.role })
    .from(orgMember)
    .innerJoin(user, eq(user.id, orgMember.userId))
    .where(and(eq(orgMember.organizationId, organizationId), sql`lower(${user.handle}) = lower(${handle})`));
  if (!row) throw notFound(`Person not found: @${handle}.`);
  return row;
}

/**
 * Admin count of the organization, locking the admin rows (SELECT ... FOR UPDATE) so two concurrent
 * demotions or removals cannot both see two admins and leave none. Call inside the write's transaction.
 * Only people count: an agent member cannot sign in to Administração, so it never is "the last admin".
 */
async function lockedAdminCount(tx: Pick<Db, "select">, organizationId: string): Promise<number> {
  const rows = await tx
    .select({ userId: orgMember.userId, kind: user.kind })
    .from(orgMember)
    .innerJoin(user, eq(user.id, orgMember.userId))
    .where(and(eq(orgMember.organizationId, organizationId), eq(orgMember.role, "admin")))
    .for("update", { of: orgMember });
  return rows.filter((r) => r.kind === "person").length;
}

const LAST_ADMIN = "The organization needs at least one admin.";

export async function listPeople(ctx: Ctx): Promise<ListPeopleOutput> {
  const access = await requireOrgAdmin(ctx);
  return { people: await loadPeople(ctx.db, access.org.id, nowOf(ctx)) };
}

/**
 * Adds a person by GitHub handle before their first login: a user row with that handle and no
 * identity, so the first GitHub login attaches to it (services/users.ts). A person removed earlier
 * is added back to the same user row. Optional projects are joined as member.
 */
export async function addPerson(ctx: Ctx, input: AddPersonInput): Promise<AdminPerson> {
  return addMember(ctx, {
    handle: input.handle,
    kind: "person",
    displayName: input.handle,
    avatarUrl: null,
    role: "member",
    projects: input.projects ?? [],
  });
}

/**
 * Shared by addPerson and createAgent: a new user row of that kind, or the same row of a member
 * removed earlier (an agent comes back with the given name and photo). A handle taken by the other
 * kind, by another organization or by a current member is `invalid_value`.
 */
export async function addMember(
  ctx: Ctx,
  input: {
    handle: string;
    kind: "person" | "agent";
    displayName: string;
    avatarUrl: string | null;
    role: "admin" | "member";
    projects: string[];
  },
): Promise<AdminPerson> {
  const access = await requireOrgAdmin(ctx);
  const orgId = access.org.id;
  const projectIds: string[] = [];
  for (const slug of new Set(input.projects)) {
    const p = await findProject(ctx, slug);
    if (p.archivedAt) throw invalidValue(`Project ${p.name} is archived.`);
    projectIds.push(p.id);
  }

  const userId = await ctx.db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: user.id, organizationId: user.organizationId, kind: user.kind })
      .from(user)
      .where(sql`lower(${user.handle}) = lower(${input.handle})`);
    let id: string;
    if (existing) {
      if (existing.organizationId !== orgId) throw invalidValue(`User @${input.handle} already exists.`);
      if (existing.kind !== input.kind) {
        throw invalidValue(
          existing.kind === "agent"
            ? `@${input.handle} is an agent: add it as an agent.`
            : `@${input.handle} is a person and cannot become an agent.`,
        );
      }
      const [member] = await tx
        .select({ userId: orgMember.userId })
        .from(orgMember)
        .where(and(eq(orgMember.organizationId, orgId), eq(orgMember.userId, existing.id)));
      if (member) throw invalidValue(`@${input.handle} is already in the organization.`);
      id = existing.id;
      if (input.kind === "agent") {
        await tx
          .update(user)
          .set({ displayName: input.displayName, avatarUrl: input.avatarUrl })
          .where(eq(user.id, id));
      }
    } else {
      const [created] = await tx
        .insert(user)
        .values({
          organizationId: orgId,
          handle: input.handle,
          displayName: input.displayName,
          avatarUrl: input.avatarUrl,
          kind: input.kind,
        })
        .returning({ id: user.id });
      id = created.id;
    }
    await tx.insert(orgMember).values({ organizationId: orgId, userId: id, role: input.role });
    for (const projectId of projectIds) {
      await tx
        .insert(projectMember)
        .values({ organizationId: orgId, projectId, userId: id, role: "member" })
        .onConflictDoNothing();
    }
    return id;
  });

  const [person] = await loadPeople(ctx.db, orgId, nowOf(ctx), [userId]);
  return person;
}

/** Sets the org role. Demoting the last admin is refused. */
export async function setOrgRole(ctx: Ctx, input: SetOrgRoleInput): Promise<AdminPerson> {
  const access = await requireOrgAdmin(ctx);
  const orgId = access.org.id;
  const target = await findMember(ctx.db, orgId, input.handle);
  if (target.role !== input.role) {
    await ctx.db.transaction(async (tx) => {
      if (target.kind === "person" && target.role === "admin" && (await lockedAdminCount(tx, orgId)) <= 1) {
        throw invalidValue(LAST_ADMIN);
      }
      await tx
        .update(orgMember)
        .set({ role: input.role })
        .where(and(eq(orgMember.organizationId, orgId), eq(orgMember.userId, target.id)));
    });
  }
  const [person] = await loadPeople(ctx.db, orgId, nowOf(ctx), [target.id]);
  return person;
}

/**
 * Removes a person from the organization: org and project memberships go, their sessions, personal
 * tokens and OAuth connections are revoked. Their cards and events stay. Removing the last admin is refused.
 */
export async function removePerson(ctx: Ctx, input: RemovePersonInput): Promise<{ handle: string; removed: true }> {
  const access = await requireOrgAdmin(ctx);
  const orgId = access.org.id;
  const target = await findMember(ctx.db, orgId, input.handle);
  const now = nowOf(ctx);
  await ctx.db.transaction(async (tx) => {
    if (target.kind === "person" && target.role === "admin" && (await lockedAdminCount(tx, orgId)) <= 1) {
      throw invalidValue(LAST_ADMIN);
    }
    await tx
      .delete(projectMember)
      .where(and(eq(projectMember.organizationId, orgId), eq(projectMember.userId, target.id)));
    await tx.delete(orgMember).where(and(eq(orgMember.organizationId, orgId), eq(orgMember.userId, target.id)));
    await tx
      .update(session)
      .set({ revokedAt: now })
      .where(and(eq(session.userId, target.id), isNull(session.revokedAt)));
    await tx
      .update(apiToken)
      .set({ revokedAt: now })
      .where(and(eq(apiToken.userId, target.id), isNull(apiToken.revokedAt)));
    // OAuth connections (A4): the tokens first, then the grants they hang from.
    const grants = tx
      .select({ id: oauthGrant.id })
      .from(oauthGrant)
      .where(and(eq(oauthGrant.userId, target.id), isNull(oauthGrant.revokedAt)));
    await tx
      .update(oauthToken)
      .set({ revokedAt: now })
      .where(and(inArray(oauthToken.grantId, grants), isNull(oauthToken.revokedAt)));
    await tx
      .update(oauthGrant)
      .set({ revokedAt: now })
      .where(and(eq(oauthGrant.userId, target.id), isNull(oauthGrant.revokedAt)));
  });
  return { handle: target.handle, removed: true };
}
