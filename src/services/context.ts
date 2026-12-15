import { and, eq, inArray, isNotNull, isNull, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/types";
import { card, organization, orgMember, project, projectMember, user } from "@/db/schema";
import type { Card, Project, User } from "@/db/schema";
import type { Actor as DomainActor, ProjectRole, Resource } from "@/domain/can";
import { parseCardRef } from "@/domain/card-ref";
import { notFound } from "@/domain/errors";

/** Who is acting. `client` is the label recorded on every event (for example `claude-code`, `web`). */
export type Actor = {
  userId: string;
  organizationId: string;
  client: string;
};

/** First argument of every service: `fn(ctx, input)`. Only services touch `ctx.db`. */
export type Ctx = {
  db: Db;
  actor: Actor;
  /** Injectable clock; defaults to the system clock. */
  now?: () => Date;
};

export function nowOf(ctx: Ctx): Date {
  return ctx.now ? ctx.now() : new Date();
}

/** The actor's organization settings and roles, loaded once per service call. */
export type Access = {
  org: { id: string; timezone: string; staleDays: number };
  /** The domain actor that `can()` takes. */
  actor: DomainActor;
  /** Project id -> the actor's role in it. */
  projectRoles: Map<string, ProjectRole>;
  /** Personal project id -> its owner, for every personal project of the organization. */
  personalOwners: Map<string, string>;
};

export async function loadAccess(ctx: Ctx): Promise<Access> {
  const { db, actor } = ctx;
  const [org] = await db
    .select({
      id: organization.id,
      timezone: organization.timezone,
      staleDays: organization.staleDays,
    })
    .from(organization)
    .where(eq(organization.id, actor.organizationId));
  if (!org) throw notFound("Organization not found.");

  const [membership] = await db
    .select({ role: orgMember.role })
    .from(orgMember)
    .where(and(eq(orgMember.organizationId, org.id), eq(orgMember.userId, actor.userId)));

  // The actor's memberships and every personal project of the org, in one query.
  const rows = await db
    .select({ projectId: project.id, personalOwnerId: project.personalOwnerId, role: projectMember.role })
    .from(project)
    .leftJoin(
      projectMember,
      and(eq(projectMember.projectId, project.id), eq(projectMember.userId, actor.userId)),
    )
    .where(
      and(
        eq(project.organizationId, org.id),
        or(isNotNull(projectMember.userId), isNotNull(project.personalOwnerId)),
      ),
    );
  const memberships = rows.flatMap((r) => (r.role ? [{ projectId: r.projectId, role: r.role }] : []));
  const personal = rows.flatMap((r) => (r.personalOwnerId ? [{ id: r.projectId, ownerId: r.personalOwnerId }] : []));

  return {
    org,
    actor: { userId: actor.userId, orgRole: membership?.role ?? null },
    projectRoles: new Map(memberships.map((m) => [m.projectId, m.role])),
    personalOwners: new Map(personal.map((p) => [p.id, p.ownerId])),
  };
}

/** Resource for `can()` on a project, optionally on one of its cards. */
export function resourceFor(
  access: Access,
  projectId: string,
  target?: CardPeople,
): Resource {
  return {
    projectRole: access.projectRoles.get(projectId) ?? null,
    personalOwnerId: access.personalOwners.get(projectId) ?? null,
    ...(target
      ? { card: { ownerId: target.ownerId, coOwnerIds: target.coOwnerIds, requesterId: target.requesterId } }
      : {}),
  };
}

/** The people of a card that `can()` and the people lists look at. */
export type CardPeople = Pick<Card, "ownerId" | "coOwnerIds" | "requesterId">;

/** SQL condition: `userId` does the card's work (its owner or a co-owner). */
export function responsibleSql(userId: string): SQL {
  return sql`(${card.ownerId} = ${userId} or ${userId} = any(${card.coOwnerIds}))`;
}

export const isOrgAdmin = (access: Access) => access.actor.orgRole === "admin";

/**
 * SQL condition: the card is readable by the actor. Org admins read every project; others read
 * projects they belong to plus cards they own, co-own or requested (the "owner" role of `can()`).
 * Someone outside the organization reads nothing. Nobody reads another person's personal project.
 */
export function cardReadableSql(access: Access) {
  if (access.actor.orgRole === null) return sql`false`;
  const hidden = [...access.personalOwners]
    .filter(([, ownerId]) => ownerId !== access.actor.userId)
    .map(([id]) => id);
  const notHidden = hidden.length > 0 ? notInArray(card.projectId, hidden) : sql`true`;
  if (isOrgAdmin(access)) return notHidden;
  const ids = [...access.projectRoles.keys()];
  const own = sql`(${responsibleSql(access.actor.userId)} or ${card.requesterId} = ${access.actor.userId})`;
  if (ids.length === 0) return sql`(${own} and ${notHidden})`;
  return sql`((${inArray(card.projectId, ids)} or ${own}) and ${notHidden})`;
}

/** SQL condition: the project is not someone else's personal project. */
export function notForeignPersonalSql(ctx: Ctx) {
  return or(isNull(project.personalOwnerId), eq(project.personalOwnerId, ctx.actor.userId));
}

// ---------------------------------------------------------------- lookups

/** Public card reference: `{PROJECT_SLUG}-{number}`. */
export function refOf(projectSlug: string, number: number): string {
  return `${projectSlug.toUpperCase()}-${number}`;
}

/** Project of the organization by slug (case-insensitive), or `not_found`. */
export async function findProject(ctx: Ctx, slug: string): Promise<Project> {
  const [row] = await ctx.db
    .select()
    .from(project)
    .where(
      and(
        eq(project.organizationId, ctx.actor.organizationId),
        sql`lower(${project.slug}) = lower(${slug})`,
        notForeignPersonalSql(ctx),
      ),
    );
  if (!row) throw notFound(`Project not found: ${slug}.`);
  return row;
}

/** Card by ref within the organization, or `not_found`. Authorization is the caller's job. */
export async function findCardByRef(
  ctx: Ctx,
  ref: string,
): Promise<{ card: Card; project: Project }> {
  const parsed = parseCardRef(ref);
  if (!parsed) throw notFound(`Card not found: ${ref}.`);
  const [row] = await ctx.db
    .select({ card, project })
    .from(card)
    .innerJoin(project, eq(card.projectId, project.id))
    .where(
      and(
        eq(project.organizationId, ctx.actor.organizationId),
        sql`lower(${project.slug}) = lower(${parsed.slug})`,
        eq(card.number, parsed.number),
        notForeignPersonalSql(ctx),
      ),
    );
  if (!row) throw notFound(`Card not found: ${ref}.`);
  return row;
}

/** User of the organization by handle (case-insensitive), or null. */
export async function findUserByHandle(
  ctx: Ctx,
  handle: string,
): Promise<{ id: string; handle: string } | null> {
  const [row] = await ctx.db
    .select({ id: user.id, handle: user.handle })
    .from(user)
    .where(
      and(
        eq(user.organizationId, ctx.actor.organizationId),
        sql`lower(${user.handle}) = lower(${handle.replace(/^@/, "")})`,
      ),
    );
  return row ?? null;
}

/**
 * A typed person name as compared to handles and display names: no leading @, no accents,
 * lower case, single spaces. "  Zimá  Rodrigues" and "zima rodrigues" compare equal.
 */
export function normalizePersonName(typed: string): string {
  return typed
    .trim()
    .replace(/^@/, "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Org member whose display name equals the typed name (see `normalizePersonName`), when exactly one
 * matches; null otherwise. Agents often pass the name the person sees in Caldo, not the handle.
 */
export async function findUserByDisplayName(
  ctx: Ctx,
  typed: string,
): Promise<{ id: string; handle: string } | null> {
  const wanted = normalizePersonName(typed);
  if (!wanted) return null;
  const rows = await ctx.db
    .select({ id: user.id, handle: user.handle, name: user.displayName })
    .from(user)
    .innerJoin(
      orgMember,
      and(eq(orgMember.organizationId, ctx.actor.organizationId), eq(orgMember.userId, user.id)),
    )
    .where(eq(user.organizationId, ctx.actor.organizationId));
  const matches = rows.filter((r) => normalizePersonName(r.name ?? "") === wanted);
  return matches.length === 1 ? { id: matches[0].id, handle: matches[0].handle } : null;
}

/**
 * For a handle that matched nobody: up to three org people whose handle or display name contains
 * it (or whose handle it contains), as "@a ou @b", or "" when nothing is close. Agents only know
 * the name people use in conversation ("ralf"), not the handle ("ralfdev").
 */
export async function similarHandles(ctx: Ctx, handle: string): Promise<string> {
  const typed = normalizePersonName(handle);
  if (!typed) return "";
  const rows = await ctx.db
    .select({ handle: user.handle, name: user.displayName })
    .from(user)
    .innerJoin(
      orgMember,
      and(eq(orgMember.organizationId, ctx.actor.organizationId), eq(orgMember.userId, user.id)),
    )
    .where(eq(user.organizationId, ctx.actor.organizationId));
  const close = rows
    .filter(({ handle: h, name }) => {
      const lower = h.toLowerCase();
      return lower.includes(typed) || typed.includes(lower) || normalizePersonName(name ?? "").includes(typed);
    })
    .map((r) => `@${r.handle}`)
    .sort()
    .slice(0, 3);
  return close.join(" or ");
}

/** "Person not found in owner: ralf. Did you mean @ralfdev?" */
export async function personNotFound(ctx: Ctx, field: string, handle: string): Promise<string> {
  const similar = await similarHandles(ctx, handle);
  return `Person not found in ${field}: ${handle}.${similar ? ` Did you mean ${similar}?` : ""}`;
}

/** Handles of the given user ids. */
export async function handlesById(
  db: Db,
  ids: Iterable<string | null | undefined>,
): Promise<Map<string, string>> {
  const unique = [...new Set([...ids].filter((id): id is string => !!id))];
  if (unique.length === 0) return new Map();
  const rows = await db
    .select({ id: user.id, handle: user.handle })
    .from(user)
    .where(inArray(user.id, unique));
  return new Map(rows.map((r) => [r.id, r.handle]));
}

/** A person named in an "unknown person" error. */
export type NamedPerson = { handle: string; displayName: string };

/**
 * People a card operation on the project can name (owner, requester, mention): org members who
 * belong to the project, plus the card's owner, co-owners and requester. Call it only after the
 * actor was authorized on the project. An actor who reaches the card only as one of those (not an
 * org admin, not a project member) cannot see the project's members, so only the card's people are listed.
 */
export async function projectPeople(
  ctx: Ctx,
  projectId: string,
  target?: CardPeople,
): Promise<NamedPerson[]> {
  const extra = [target?.ownerId, ...(target?.coOwnerIds ?? []), target?.requesterId].filter(
    (id): id is string => !!id,
  );
  const [self] = await ctx.db
    .select({ orgRole: orgMember.role, projectRole: projectMember.role })
    .from(orgMember)
    .leftJoin(
      projectMember,
      and(eq(projectMember.userId, orgMember.userId), eq(projectMember.projectId, projectId)),
    )
    .where(and(eq(orgMember.organizationId, ctx.actor.organizationId), eq(orgMember.userId, ctx.actor.userId)));
  const seesMembers = self?.orgRole === "admin" || (self?.projectRole ?? null) !== null;
  if (!seesMembers && extra.length === 0) return [];
  const rows = await ctx.db
    .selectDistinct({ handle: user.handle, displayName: user.displayName })
    .from(user)
    .innerJoin(
      orgMember,
      and(eq(orgMember.userId, user.id), eq(orgMember.organizationId, ctx.actor.organizationId)),
    )
    .leftJoin(
      projectMember,
      and(eq(projectMember.userId, user.id), eq(projectMember.projectId, projectId)),
    )
    .where(
      and(
        eq(user.organizationId, ctx.actor.organizationId),
        !seesMembers
          ? inArray(user.id, extra)
          : extra.length > 0
            ? or(isNotNull(projectMember.userId), inArray(user.id, extra))
            : isNotNull(projectMember.userId),
      ),
    );
  return sortPeople(rows);
}

export function sortPeople<T extends NamedPerson>(people: T[]): T[] {
  return [...people].sort((a, b) => a.handle.toLowerCase().localeCompare(b.handle.toLowerCase()));
}

/** Sentence listing people as "handle (Display Name)", appended to "unknown person" errors. */
export function validPeopleSentence(people: NamedPerson[]): string {
  if (people.length === 0) return "No people available.";
  return `Valid people: ${people.map((p) => `${p.handle} (${p.displayName})`).join(", ")}.`;
}

/** A person as the UI shows them: handle, display name and photo; `is_agent` only on agent members. */
export type Person = { handle: string; name: string; avatar_url: string | null; is_agent?: true };

export function toPerson(row: Pick<User, "handle" | "displayName" | "avatarUrl" | "kind">): Person {
  const person: Person = { handle: row.handle, name: row.displayName, avatar_url: row.avatarUrl };
  if (row.kind === "agent") person.is_agent = true;
  return person;
}

/** People of the given user ids, in one query. */
export async function peopleById(
  db: Db,
  ids: Iterable<string | null | undefined>,
): Promise<Map<string, Person>> {
  const unique = [...new Set([...ids].filter((id): id is string => !!id))];
  if (unique.length === 0) return new Map();
  const rows = await db
    .select({ id: user.id, handle: user.handle, displayName: user.displayName, avatarUrl: user.avatarUrl, kind: user.kind })
    .from(user)
    .where(inArray(user.id, unique));
  return new Map(rows.map((r) => [r.id, toPerson(r)]));
}

/** A project as the UI shows it next to a card. */
export type ProjectRef = { id: string; slug: string; name: string; icon_url: string | null };

export function toProjectRef(p: Pick<Project, "id" | "slug" | "name" | "iconUrl">): ProjectRef {
  return { id: p.id, slug: p.slug, name: p.name, icon_url: p.iconUrl };
}

export async function isProjectMember(db: Db, projectId: string, userId: string) {
  const [row] = await db
    .select({ userId: projectMember.userId })
    .from(projectMember)
    .where(and(eq(projectMember.projectId, projectId), eq(projectMember.userId, userId)));
  return !!row;
}

// ---------------------------------------------------------------- days

function tzOffsetMs(timezone: string, instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return asUtc - (instant.getTime() - instant.getMilliseconds());
}

/** First instant of a calendar day (`YYYY-MM-DD`) in a timezone. */
export function dayStart(day: string, timezone: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  const midnightUtc = Date.UTC(y, m - 1, d);
  let t = midnightUtc - tzOffsetMs(timezone, new Date(midnightUtc));
  t = midnightUtc - tzOffsetMs(timezone, new Date(t));
  return new Date(t);
}
