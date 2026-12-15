/**
 * Cards query (`/cards`, docs/ui/ds/app-v3.html "Cards"): every card the viewer can read, filtered
 * by text, status, project, owner, requester, due window and attention, sorted and paged. Read-only.
 * Visibility is `cardReadableSql` (the "read" cell of `can()`); a project filter the viewer cannot
 * read is `not_found`, like `search_cards`.
 */
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { card, orgMember, project, user, workstream } from "@/db/schema";
import {
  CARD_QUERY_PAGE_SIZE,
  type CardQueryInput,
  type CardQueryResponse,
  type CardQueryRow,
} from "@/contracts";
import { decide } from "@/domain/can";
import { parseCardRef } from "@/domain/card-ref";
import { invalidValue, notFound } from "@/domain/errors";
import { OPEN_STATUSES, overdueDays, staleCutoffDay, staleIdleDays } from "@/domain/open-card";
import { addDays, todayIn } from "@/domain/size";
import { likePattern } from "./cards";
import {
  type Ctx,
  type Person,
  cardReadableSql,
  dayStart,
  findProject,
  loadAccess,
  nowOf,
  refOf,
  resourceFor,
  responsibleSql,
  toPerson,
  toProjectRef,
} from "./context";
import { overdueWaitSql } from "./attention";
import { lastEventAtSql } from "./events";
import { requireWorkstream, toWorkstreamRef } from "./workstreams";

/** Latest event of the card (by the day it happened), or its update time when it has none. */
const lastActivitySql = (timezone: string) =>
  sql<Date>`coalesce(${lastEventAtSql(timezone)}, ${card.updatedAt})`.mapWith(card.updatedAt);


export async function queryCards(ctx: Ctx, input: CardQueryInput = {}): Promise<CardQueryResponse> {
  const access = await loadAccess(ctx);
  const orgId = ctx.actor.organizationId;
  const tz = access.org.timezone;
  const lastActivity = lastActivitySql(tz);
  const now = nowOf(ctx);
  const today = todayIn(tz, now);

  const people = await ctx.db
    .select({ user, role: orgMember.role })
    .from(user)
    .leftJoin(orgMember, and(eq(orgMember.userId, user.id), eq(orgMember.organizationId, orgId)))
    .where(eq(user.organizationId, orgId))
    .orderBy(asc(sql`lower(${user.displayName})`));
  const byId = new Map(people.map((p) => [p.user.id, toPerson(p.user)]));
  const personOf = (handle: string) => {
    const wanted = handle.replace(/^@/, "").toLowerCase();
    const found = people.find((p) => p.user.handle.toLowerCase() === wanted);
    if (!found) throw notFound(`Person not found: ${handle}.`);
    return found.user.id;
  };

  // Status scope: the base of both counts ("5 de 41 abertos").
  const status = input.status ?? "open";
  const scope: SQL[] = [eq(card.organizationId, orgId), cardReadableSql(access)];
  if (status === "open") scope.push(inArray(card.status, [...OPEN_STATUSES]));
  else if (status !== "all") scope.push(eq(card.status, status));

  const filters: SQL[] = [];
  let selectedProjectId: string | undefined;
  if (input.project) {
    const proj = await findProject(ctx, input.project);
    selectedProjectId = proj.id;
    if (decide(access.actor, "read", resourceFor(access, proj.id)) === "no_access") {
      throw notFound(`Project not found: ${input.project}.`);
    }
    filters.push(eq(card.projectId, proj.id));
  }
  let selectedWorkstreamId: string | undefined;
  if (input.workstream) {
    if (!selectedProjectId) throw invalidValue("To filter by workstream, choose the project.");
    const ws = await requireWorkstream(ctx.db, selectedProjectId, input.workstream);
    selectedWorkstreamId = ws.id;
    filters.push(eq(card.workstreamId, ws.id));
  }
  if (input.owner) filters.push(responsibleSql(personOf(input.owner)));
  if (input.requester) filters.push(eq(card.requesterId, personOf(input.requester)));

  const q = input.q?.trim();
  if (q) {
    const pattern = likePattern(q);
    const text = [sql`${card.title} ilike ${pattern}`, sql`${card.definition} ilike ${pattern}`];
    const ref = parseCardRef(q);
    if (ref) {
      text.push(and(sql`lower(${project.slug}) = lower(${ref.slug})`, eq(card.number, ref.number)) as SQL);
    }
    filters.push(or(...text) as SQL);
  }

  switch (input.due) {
    case "overdue":
      filters.push(lt(card.dueOn, today));
      break;
    case "next7":
      filters.push(and(gte(card.dueOn, today), lte(card.dueOn, addDays(today, 6))) as SQL);
      break;
    case "next30":
      filters.push(and(gte(card.dueOn, today), lte(card.dueOn, addDays(today, 29))) as SQL);
      break;
    case "set":
      filters.push(isNotNull(card.dueOn));
      break;
    case "none":
      filters.push(isNull(card.dueOn));
      break;
  }

  if (input.attention) {
    const staleBefore = dayStart(addDays(staleCutoffDay(today, access.org.staleDays), 1), tz);
    filters.push(
      or(
        and(eq(card.status, "doing"), sql`${lastActivity} < ${staleBefore.toISOString()}`),
        overdueWaitSql(today),
      ) as SQL,
    );
  }

  const where = and(...scope, ...filters);
  const [{ n: total }] = await ctx.db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(card)
    .innerJoin(project, eq(card.projectId, project.id))
    .where(where);
  const [{ n: scopeTotal }] =
    filters.length === 0
      ? [{ n: total }]
      : await ctx.db
          .select({ n: sql<number>`count(*)`.mapWith(Number) })
          .from(card)
          .where(and(...scope));

  const pageSize = CARD_QUERY_PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(input.page ?? 1, pages);

  const order =
    input.sort === "due"
      ? [sql`${card.dueOn} asc nulls last`, desc(lastActivity), desc(card.id)]
      : input.sort === "created"
        ? [desc(card.createdAt), desc(card.id)]
        : [desc(lastActivity), desc(card.id)];

  const rows = await ctx.db
    .select({ card, project, workstream, last: lastActivity })
    .from(card)
    .innerJoin(project, eq(card.projectId, project.id))
    .leftJoin(workstream, eq(card.workstreamId, workstream.id))
    .where(where)
    .orderBy(...order)
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const cards: CardQueryRow[] = rows.map(({ card: c, project: p, workstream: ws, last }) => {
    return {
      ref: refOf(p.slug, c.number),
      title: c.title,
      project: toProjectRef(p),
      workstream: ws ? toWorkstreamRef(ws) : null,
      owner: c.ownerId ? (byId.get(c.ownerId) ?? null) : null,
      status: c.status,
      last_event_at: last.toISOString(),
      due_on: c.dueOn,
      stale_days: staleIdleDays(c, tz, last, today, access.org.staleDays),
      overdue_days: overdueDays(c, today),
    };
  });

  const projects = await ctx.db
    .select()
    .from(project)
    .where(
      and(
        eq(project.organizationId, orgId),
        // The applied project stays selectable even when archived (an old link), so the filter shows it.
        selectedProjectId ? or(isNull(project.archivedAt), eq(project.id, selectedProjectId)) : isNull(project.archivedAt),
      ),
    )
    .orderBy(asc(sql`lower(${project.name})`));

  const workstreams = selectedProjectId
    ? await ctx.db
        .select()
        .from(workstream)
        .where(
          and(
            eq(workstream.projectId, selectedProjectId),
            selectedWorkstreamId
              ? or(isNull(workstream.archivedAt), eq(workstream.id, selectedWorkstreamId))
              : isNull(workstream.archivedAt),
          ),
        )
        .orderBy(asc(workstream.name))
    : [];

  const viewer: Person = byId.get(ctx.actor.userId) ?? {
    handle: ctx.actor.userId,
    name: ctx.actor.userId,
    avatar_url: null,
  };
  return {
    as_of: now.toISOString(),
    today,
    timezone: tz,
    viewer,
    total,
    scope_total: scopeTotal,
    page,
    pages,
    page_size: pageSize,
    cards,
    filters: {
      projects: projects
        .filter((p) => decide(access.actor, "read", resourceFor(access, p.id)) !== "no_access")
        .map(toProjectRef),
      // Someone outside the organization (never added, or removed) does not get the team directory.
      people:
        access.actor.orgRole === null
          ? []
          : people.filter((p) => p.role !== null).map((p) => toPerson(p.user)),
      workstreams: workstreams.map(toWorkstreamRef),
    },
  };
}
