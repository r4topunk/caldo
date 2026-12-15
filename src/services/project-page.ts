/**
 * The Projeto screen (docs/ui/ds/app-v3.html, decision A3): a list grouped by status, not a board.
 * Every tab carries the head (open and done counts, members with roles and open counts); the body
 * is the requested tab's. Read-only. No access to the project is `not_found` (AGENTS rule 4).
 */
import { and, asc, count, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { card, objective, projectMember, user, workstream } from "@/db/schema";
import type { Card } from "@/db/schema";
import {
  PROJECT_DONE_WEEKS_DEFAULT,
  PROJECT_DONE_WEEKS_MAX,
  PROJECT_OPEN_GROUPS,
  type OpenSignal,
  type ProjectDoneCard,
  type ProjectPageMember,
  type ProjectOpenCard,
  type ProjectOpenGroup,
  type ProjectPageQuery,
  type ProjectPageResponse,
} from "@/contracts";
import { decide } from "@/domain/can";
import { notFound } from "@/domain/errors";
import { describeLink } from "@/domain/link";
import { OPEN_STATUSES, overdueDays, staleIdleDays } from "@/domain/open-card";
import { addDays, dayIn, todayIn } from "@/domain/size";
import {
  type Ctx,
  type Person,
  dayStart,
  findProject,
  loadAccess,
  nowOf,
  peopleById,
  refOf,
  resourceFor,
  toPerson,
  toProjectRef,
} from "./context";
import { lastEventAtSql } from "./events";
import { getFeedByProject, isRequest, mondayOf } from "./project-feed";
import { requireWorkstream, toWorkstreamRef } from "./workstreams";
import { objectiveRef } from "@/domain/objective";
import { listProjectObjectives, projectObjectivesBlock, requireProjectObjective } from "./objectives";

const ROLE_ORDER = { lead: 0, member: 1, viewer: 2 } as const;

const isUrl = (v: string | null): v is string => !!v && /^https?:\/\/\S+$/i.test(v.trim());

/**
 * The most useful fact of an open card, by priority: an overdue wait or a stale doing card, the
 * recheck day of a wait, the due date, who asked for it, the age of the last event.
 */
export function openSignal(
  c: Pick<Card, "status" | "recheckOn" | "dueOn" | "ownerId" | "requesterId" | "createdAt">,
  last: Date,
  opts: { today: string; timezone: string; staleDays: number; person: (id: string) => Person },
): OpenSignal {
  const overdue = overdueDays(c, opts.today);
  if (overdue !== null && c.recheckOn) return { kind: "overdue", recheck_on: c.recheckOn, days: overdue };
  const idle = staleIdleDays(c, opts.timezone, last, opts.today, opts.staleDays);
  if (idle !== null) return { kind: "stale", idle_business_days: idle };
  if (c.status === "waiting" && c.recheckOn) return { kind: "recheck", recheck_on: c.recheckOn };
  if (c.dueOn) return { kind: "due", due_on: c.dueOn };
  if (isRequest(c)) return { kind: "asked", by: opts.person(c.requesterId), at: c.createdAt.toISOString() };
  return { kind: "age", at: last.toISOString() };
}

const isAlert = (s: OpenSignal) => s.kind === "overdue" || s.kind === "stale";

/** Alerts first; then waits by recheck day, everything else by the latest event. */
function compareOpen(a: ProjectOpenCard, b: ProjectOpenCard): number {
  const alert = Number(isAlert(b.signal)) - Number(isAlert(a.signal));
  if (alert !== 0) return alert;
  if (a.status === "waiting") {
    const ra = a.signal.kind === "recheck" || a.signal.kind === "overdue" ? a.signal.recheck_on : "9999-12-31";
    const rb = b.signal.kind === "recheck" || b.signal.kind === "overdue" ? b.signal.recheck_on : "9999-12-31";
    if (ra !== rb) return ra < rb ? -1 : 1;
  }
  return b.last_event_at.localeCompare(a.last_event_at);
}

export async function getProjectPage(ctx: Ctx, input: ProjectPageQuery): Promise<ProjectPageResponse> {
  const access = await loadAccess(ctx);
  const p = await findProject(ctx, input.slug);
  if (decide(access.actor, "read", resourceFor(access, p.id)) === "no_access") {
    throw notFound(`Project not found: ${input.slug}.`);
  }
  const { db } = ctx;
  const tz = access.org.timezone;
  const now = nowOf(ctx);
  const today = todayIn(tz, now);
  const monday = mondayOf(today);

  // ---- members
  const memberRows = await db
    .select({ user, role: projectMember.role })
    .from(projectMember)
    .innerJoin(user, eq(user.id, projectMember.userId))
    .where(eq(projectMember.projectId, p.id));

  // ---- open cards, with the latest event of each
  const lastEventAt = lastEventAtSql(tz);
  const allOpen = await db
    .select({ card, lastEventAt })
    .from(card)
    .where(and(eq(card.projectId, p.id), inArray(card.status, [...OPEN_STATUSES])))
    .orderBy(desc(card.number)); // ties in compareOpen keep the newest card first

  // ---- workstreams: the filter, the chips and each row's label
  const filter = input.workstream ? await requireWorkstream(db, p.id, input.workstream) : null;
  const wsRows = await db.select().from(workstream).where(eq(workstream.projectId, p.id)).orderBy(asc(workstream.name));
  const wsById = new Map(wsRows.map((w) => [w.id, toWorkstreamRef(w)]));
  const wsOf = (id: string | null) => (id ? (wsById.get(id) ?? null) : null);
  const openByWs = new Map<string, number>();
  for (const r of allOpen) {
    const id = r.card.workstreamId;
    if (id) openByWs.set(id, (openByWs.get(id) ?? 0) + 1);
  }
  const workstreams = wsRows
    .filter((w) => w.archivedAt === null || (openByWs.get(w.id) ?? 0) > 0 || w.id === filter?.id)
    .map((w) => ({ ...toWorkstreamRef(w), open_count: openByWs.get(w.id) ?? 0 }));
  // ---- objectives: the filter ("none" = cards without one) and each row's ref
  const objectiveFilter =
    input.objective === undefined
      ? null
      : input.objective.trim().toLowerCase() === "none"
        ? ("none" as const)
        : await requireProjectObjective(db, p, input.objective);
  const objectiveNumbers = new Map(
    (await db.select({ id: objective.id, number: objective.number }).from(objective).where(eq(objective.projectId, p.id))).map(
      (o) => [o.id, o.number],
    ),
  );
  const objOf = (id: string | null) => {
    const n = id ? objectiveNumbers.get(id) : undefined;
    return n === undefined ? null : objectiveRef(p.slug, n);
  };
  const matchesObjective = (c: Card) =>
    objectiveFilter === null ? true : objectiveFilter === "none" ? c.objectiveId === null : c.objectiveId === objectiveFilter.id;
  const openRows = allOpen.filter((r) => (!filter || r.card.workstreamId === filter.id) && matchesObjective(r.card));
  const inFilter = and(
    filter ? eq(card.workstreamId, filter.id) : undefined,
    objectiveFilter === null
      ? undefined
      : objectiveFilter === "none"
        ? isNull(card.objectiveId)
        : eq(card.objectiveId, objectiveFilter.id),
  );

  // A raw SQL expression has no column encoder: postgres-js rejects a Date param, so compare ISO strings.
  const doneAt = sql`coalesce(${card.doneAt}, ${card.updatedAt})`;
  const [doneTotal] = await db
    .select({ n: count() })
    .from(card)
    .where(and(eq(card.projectId, p.id), eq(card.status, "done")));
  const [doneWeek] = await db
    .select({ n: count() })
    .from(card)
    .where(and(eq(card.projectId, p.id), eq(card.status, "done"), gte(doneAt, dayStart(monday, tz).toISOString())));

  const people = await peopleById(db, [
    ctx.actor.userId,
    ...allOpen.flatMap((r) => [r.card.ownerId, ...r.card.coOwnerIds, r.card.requesterId]),
  ]);
  for (const m of memberRows) people.set(m.user.id, toPerson(m.user));
  const person = (id: string): Person => people.get(id) ?? { handle: id, name: id, avatar_url: null };

  const openByOwner = new Map<string, number>();
  for (const r of allOpen) {
    for (const id of [r.card.ownerId, ...r.card.coOwnerIds]) {
      if (id) openByOwner.set(id, (openByOwner.get(id) ?? 0) + 1);
    }
  }
  const members: ProjectPageMember[] = memberRows
    .map((m) => ({ person: toPerson(m.user), role: m.role, open_count: openByOwner.get(m.user.id) ?? 0 }))
    .sort(
      (a, b) =>
        ROLE_ORDER[a.role] - ROLE_ORDER[b.role] ||
        a.person.name.localeCompare(b.person.name, "pt-BR", { sensitivity: "base" }),
    );

  const head = {
    project: { ...toProjectRef(p), archived: p.archivedAt !== null },
    viewer: person(ctx.actor.userId),
    timezone: tz,
    today,
    open_count: allOpen.length,
    done_this_week: Number(doneWeek?.n ?? 0),
    done_count: Number(doneTotal?.n ?? 0),
    members,
    workstreams,
    workstream: filter ? toWorkstreamRef(filter) : null,
    objectives: await projectObjectivesBlock(ctx, p, { timezone: tz, today, staleDays: access.org.staleDays }, person),
    objective_filter:
      objectiveFilter === null ? null : objectiveFilter === "none" ? ("none" as const) : objectiveRef(p.slug, objectiveFilter.number),
  };

  const tab = input.tab ?? "open";

  if (tab === "open") {
    const opts = { today, timezone: tz, staleDays: access.org.staleDays, person };
    const cards: ProjectOpenCard[] = openRows.map(({ card: c, lastEventAt: at }) => {
      const last = at ?? c.updatedAt;
      return {
        ref: refOf(p.slug, c.number),
        title: c.title,
        status: c.status as ProjectOpenGroup,
        owner: c.ownerId ? person(c.ownerId) : null,
        workstream: wsOf(c.workstreamId),
        objective: objOf(c.objectiveId),
        done_when: c.doneWhen,
        waiting_for: c.waitingFor,
        last_event_at: last.toISOString(),
        signal: openSignal(c, last, opts),
      };
    });
    const counts = Object.fromEntries(
      PROJECT_OPEN_GROUPS.map((s) => [s, cards.filter((c) => c.status === s).length]),
    ) as Record<ProjectOpenGroup, number>;
    return {
      ...head,
      tab,
      counts,
      overdue_count: cards.filter((c) => c.signal.kind === "overdue").length,
      stale_count: cards.filter((c) => c.signal.kind === "stale").length,
      groups: PROJECT_OPEN_GROUPS.map((status) => ({
        status,
        cards: cards.filter((c) => c.status === status).sort(compareOpen),
      })).filter((g) => g.cards.length > 0),
    };
  }

  if (tab === "done") {
    const weeks = input.weeks ?? PROJECT_DONE_WEEKS_DEFAULT;
    const firstMonday = addDays(monday, -7 * (weeks - 1));
    const since = dayStart(firstMonday, tz);
    const rows = await db
      .select()
      .from(card)
      .where(and(eq(card.projectId, p.id), eq(card.status, "done"), inFilter, gte(doneAt, since.toISOString())))
      .orderBy(desc(doneAt), desc(card.number));
    const [older] = await db
      .select({ n: count() })
      .from(card)
      .where(and(eq(card.projectId, p.id), eq(card.status, "done"), inFilter, lt(doneAt, since.toISOString())));
    const owners = await peopleById(db, rows.map((c) => c.ownerId));
    const groups = new Map<string, ProjectDoneCard[]>();
    for (const c of rows) {
      const at = c.doneAt ?? c.updatedAt;
      const week = mondayOf(dayIn(tz, at));
      const evidence = c.evidence?.trim() || null;
      const row: ProjectDoneCard = {
        ref: refOf(p.slug, c.number),
        title: c.title,
        owner: c.ownerId ? (owners.get(c.ownerId) ?? person(c.ownerId)) : null,
        workstream: wsOf(c.workstreamId),
        objective: objOf(c.objectiveId),
        done_at: at.toISOString(),
        size: c.size,
        evidence: isUrl(evidence) ? null : evidence,
        link: isUrl(evidence) ? { url: evidence, ...describeLink(evidence), evidence: true } : null,
      };
      groups.set(week, [...(groups.get(week) ?? []), row]);
    }
    return {
      ...head,
      tab,
      weeks,
      // At the cap nothing older can be loaded, so there is no "more" to offer.
      more: weeks < PROJECT_DONE_WEEKS_MAX && Number(older?.n ?? 0) > 0,
      groups: [...groups.entries()].map(([from, cards]) => ({ from, to: addDays(from, 6), cards })),
    };
  }

  if (tab === "activity") {
    const period = input.period ?? "week";
    const feed = await getFeedByProject(ctx, { projects: [p.slug], period });
    return { ...head, tab, period, from: feed.from, to: feed.to, feed: feed.projects[0] ?? null };
  }

  if (tab === "objectives") {
    const closed = await listProjectObjectives(ctx, { slug: p.slug, status: "closed" });
    return { ...head, tab, closed: closed.objectives };
  }

  return { ...head, tab: "people" };
}
