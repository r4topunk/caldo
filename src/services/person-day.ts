/**
 * A person's page (docs/ui/ds/app-v3.html "Meu dia", A2) and the team list ("Time", A8).
 *
 * Read-only: none of these records a check-in. Every card goes through `can(read)`, so cards in
 * projects the viewer cannot read never appear. Another person's page is open to the viewer only
 * when they share a project the viewer can read; otherwise it is `not_found`.
 */
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { card, cardEvent, cardFollow, checkIn, objective, orgMember, project, projectMember, user } from "@/db/schema";
import type { Card, CardEvent, Project } from "@/db/schema";
import type {
  AttentionItem,
  DayCard,
  FollowedCard,
  PeopleResponse,
  PersonDayInput,
  PersonDayResponse,
  RecordedEvent,
  TeamRow,
} from "@/contracts";
import { can, isResponsible } from "@/domain/can";
import { notFound } from "@/domain/errors";
import { calendarDaysBetween, idleBusinessDays, OPEN_STATUSES, overdueDays, staleIdleDays } from "@/domain/open-card";
import { objectiveRef } from "@/domain/objective";
import { addDays, todayIn } from "@/domain/size";
import { getAttention, staleDoingCards, untouchedRequestsTo, waitingDueCards } from "./attention";
import { unansweredMentions } from "./mentions";
import {
  type Access,
  type CardPeople,
  type Ctx,
  type Person,
  dayStart,
  isOrgAdmin,
  loadAccess,
  nowOf,
  peopleById,
  refOf,
  resourceFor,
  responsibleSql,
  sortPeople,
  toPerson,
  toProjectRef,
} from "./context";
import { atParam, eventAtSql, lastEventAtSql } from "./events";
import { toFeedEvents } from "./project-feed";

/** Open statuses shown on a person's page: Fazendo, Aguardando, A fazer (todo and inbox). */
const DAY_STATUSES = ["doing", "waiting", "todo", "inbox"] as const;
const FOLLOWING_LIMIT = 10;

type CardRow = { card: Card; project: Project };
type Member = { id: string; person: Person };

const readsCard = (access: Access, c: Pick<Card, "projectId"> & CardPeople) =>
  can(access.actor, "read", resourceFor(access, c.projectId, c));
const readsProject = (access: Access, projectId: string) =>
  can(access.actor, "read", resourceFor(access, projectId));

const unknownPerson = (id: string): Person => ({ handle: id, name: id, avatar_url: null });

// ---------------------------------------------------------------- people and projects

/** Organization member by handle (case-insensitive), or null. */
async function findMember(ctx: Ctx, handle: string): Promise<Member | null> {
  const [row] = await ctx.db
    .select({ id: user.id, handle: user.handle, displayName: user.displayName, avatarUrl: user.avatarUrl, kind: user.kind })
    .from(user)
    .innerJoin(orgMember, and(eq(orgMember.userId, user.id), eq(orgMember.organizationId, ctx.actor.organizationId)))
    .where(
      and(
        eq(user.organizationId, ctx.actor.organizationId),
        sql`lower(${user.handle}) = lower(${handle.replace(/^@/, "")})`,
      ),
    );
  return row ? { id: row.id, person: toPerson(row) } : null;
}

async function memberById(ctx: Ctx, id: string): Promise<Member> {
  const [row] = await ctx.db
    .select({ id: user.id, handle: user.handle, displayName: user.displayName, avatarUrl: user.avatarUrl, kind: user.kind })
    .from(user)
    .where(and(eq(user.id, id), eq(user.organizationId, ctx.actor.organizationId)));
  if (!row) throw notFound("Person not found.");
  return { id: row.id, person: toPerson(row) };
}

/**
 * Projects (not archived) each user belongs to that the viewer can read, by name. Users without
 * any such project are absent from the map.
 */
async function readableProjectsOf(
  ctx: Ctx,
  access: Access,
  userIds: string[],
): Promise<Map<string, Project[]>> {
  if (userIds.length === 0) return new Map();
  const rows = await ctx.db
    .select({ userId: projectMember.userId, project })
    .from(projectMember)
    .innerJoin(project, eq(project.id, projectMember.projectId))
    .where(
      and(
        eq(projectMember.organizationId, ctx.actor.organizationId),
        inArray(projectMember.userId, userIds),
        isNull(project.archivedAt),
      ),
    )
    .orderBy(asc(sql`lower(${project.name})`));
  const out = new Map<string, Project[]>();
  for (const r of rows) {
    if (!readsProject(access, r.project.id)) continue;
    out.set(r.userId, [...(out.get(r.userId) ?? []), r.project]);
  }
  return out;
}

/**
 * Org members the viewer can see, by handle: the viewer, people who belong to a project the viewer
 * can read (the Time rule) and, for org admins, every member. Personal projects never count.
 */
export async function visiblePeople(
  ctx: Ctx,
  access: Access,
): Promise<{ id: string; handle: string; displayName: string }[]> {
  const members = await ctx.db
    .select({ id: user.id, handle: user.handle, displayName: user.displayName })
    .from(user)
    .innerJoin(orgMember, and(eq(orgMember.userId, user.id), eq(orgMember.organizationId, ctx.actor.organizationId)))
    .where(eq(user.organizationId, ctx.actor.organizationId));
  if (access.actor.orgRole === null) return [];
  if (isOrgAdmin(access)) return sortPeople(members);
  const projectsOf = await readableProjectsOf(
    ctx,
    access,
    members.map((m) => m.id),
  );
  return sortPeople(members.filter((m) => m.id === ctx.actor.userId || projectsOf.has(m.id)));
}

// ---------------------------------------------------------------- the person's page

/** The viewer's own page (`/me`). */
export async function getMyDay(ctx: Ctx): Promise<PersonDayResponse> {
  const access = await loadAccess(ctx);
  const viewer = await memberById(ctx, ctx.actor.userId);
  return dayOf(ctx, access, viewer, viewer);
}

/**
 * Someone's page (`/u/:handle`). The viewer's own handle gives their own page. Unknown handle, or
 * no project the person belongs to that the viewer can read, is `not_found`.
 */
export async function getPersonDay(ctx: Ctx, input: PersonDayInput): Promise<PersonDayResponse> {
  const access = await loadAccess(ctx);
  const viewer = await memberById(ctx, ctx.actor.userId);
  const target = await findMember(ctx, input.handle);
  if (!target) throw notFound(`Person not found: ${input.handle}.`);
  if (target.id !== viewer.id) {
    const shared = await readableProjectsOf(ctx, access, [target.id]);
    if (!shared.has(target.id)) throw notFound(`Person not found: ${input.handle}.`);
  }
  return dayOf(ctx, access, viewer, target);
}

async function dayOf(ctx: Ctx, access: Access, viewer: Member, target: Member): Promise<PersonDayResponse> {
  const tz = access.org.timezone;
  const now = nowOf(ctx);
  const today = todayIn(tz, now);
  const isViewer = viewer.id === target.id;

  const [open, attention, recorded, following, check] = await Promise.all([
    openCards(ctx, access, target.id, today),
    isViewer ? getAttention(ctx).then((a) => a.items) : attentionOf(ctx, access, target.id, today),
    recordedToday(ctx, access, target, today),
    followedCards(ctx, access, target.id),
    isViewer ? checkState(ctx, target.id, today) : Promise.resolve(null),
  ]);

  return {
    day: today,
    timezone: tz,
    viewer: viewer.person,
    person: target.person,
    is_viewer: isViewer,
    attention,
    open,
    recorded_today: recorded,
    following,
    check,
  };
}

/** Open cards the person owns or co-owns, readable by the viewer, by group. */
async function openCards(
  ctx: Ctx,
  access: Access,
  personId: string,
  today: string,
): Promise<PersonDayResponse["open"]> {
  const rows = await ctx.db
    .select({ card, project, objectiveNumber: objective.number, lastEventAt: lastEventAtSql(access.org.timezone) })
    .from(card)
    .innerJoin(project, eq(card.projectId, project.id))
    .leftJoin(objective, eq(card.objectiveId, objective.id))
    .where(
      and(
        eq(card.organizationId, ctx.actor.organizationId),
        responsibleSql(personId),
        inArray(card.status, [...DAY_STATUSES]),
      ),
    );
  const visible = rows.filter((r) => readsCard(access, r.card));
  const people = await peopleById(
    ctx.db,
    visible.flatMap((r) => [
      r.card.requesterId !== r.card.ownerId ? r.card.requesterId : null,
      r.card.ownerId,
      ...r.card.coOwnerIds,
    ]),
  );
  const tz = access.org.timezone;

  const cards = visible.map((r): DayCard & { _created: number } => {
    const c = r.card;
    const latest = r.lastEventAt ?? c.updatedAt;
    const idle = c.status === "doing" ? idleBusinessDays(tz, latest, today) : null;
    const overdue = overdueDays(c, today);
    return {
      ref: refOf(r.project.slug, c.number),
      title: c.title,
      status: c.status,
      project: toProjectRef(r.project),
      latest_at: latest.toISOString(),
      done_when: c.doneWhen,
      idle_business_days: idle,
      stale: staleIdleDays(c, tz, latest, today, access.org.staleDays) !== null,
      waiting_for: c.waitingFor,
      recheck_on: c.recheckOn,
      days_overdue: overdue,
      due_on: c.dueOn,
      requester: c.requesterId !== c.ownerId ? (people.get(c.requesterId) ?? null) : null,
      shared_with: [c.ownerId, ...c.coOwnerIds]
        .filter((id): id is string => !!id && id !== personId)
        .map((id) => people.get(id) ?? unknownPerson(id)),
      asked_at: c.createdAt.toISOString(),
      objective: r.objectiveNumber === null ? null : objectiveRef(r.project.slug, r.objectiveNumber),
      _created: c.createdAt.getTime(),
    };
  });

  const strip = ({ _created, ...rest }: DayCard & { _created: number }): DayCard => (void _created, rest);
  const byLatest = (a: DayCard, b: DayCard) => b.latest_at.localeCompare(a.latest_at);
  const nullsLast = (a: string | null, b: string | null) =>
    a === b ? 0 : a === null ? 1 : b === null ? -1 : a.localeCompare(b);

  return {
    doing: cards.filter((c) => c.status === "doing").sort(byLatest).map(strip),
    waiting: cards
      .filter((c) => c.status === "waiting")
      .sort((a, b) => nullsLast(a.recheck_on, b.recheck_on) || a._created - b._created)
      .map(strip),
    todo: cards
      .filter((c) => c.status === "todo" || c.status === "inbox")
      .sort((a, b) => nullsLast(a.due_on, b.due_on) || a._created - b._created)
      .map(strip),
  };
}

/**
 * Another person's attention items, as the viewer may read them: their overdue waits, requests to
 * them they have not touched, mentions of them they have not answered, their stale doing cards. Same helpers and order as `getAttention`.
 */
async function attentionOf(
  ctx: Ctx,
  access: Access,
  personId: string,
  today: string,
): Promise<AttentionItem[]> {
  const org = eq(card.organizationId, ctx.actor.organizationId);
  const theirs = and(org, responsibleSql(personId)) as SQL;
  const visible = <T extends CardRow>(rows: T[]) => rows.filter((r) => readsCard(access, r.card));

  const waiting = visible(await waitingDueCards(ctx, theirs, today));
  const requests = visible(await untouchedRequestsTo(ctx, org, personId));
  const mentions = visible(await unansweredMentions(ctx, org, personId));
  const stale = visible(
    await staleDoingCards(ctx, theirs, { today, timezone: access.org.timezone, staleDays: access.org.staleDays }),
  );

  const people = await peopleById(ctx.db, [
    personId,
    ...waiting.map((r) => r.card.ownerId),
    ...stale.map((r) => r.card.ownerId),
    ...requests.map((r) => r.card.requesterId),
    ...mentions.map((r) => r.event.actorId),
  ]);
  const person = (id: string | null) => (id ? (people.get(id) ?? null) : null);
  const head = ({ card: c, project: p }: CardRow) => ({
    ref: refOf(p.slug, c.number),
    title: c.title,
    status: c.status,
    project: toProjectRef(p),
    mine: isResponsible(c, ctx.actor.userId),
  });

  return [
    ...waiting.map((r) => ({
      ...head(r),
      kind: "overdue_wait" as const,
      owner: person(r.card.ownerId),
      waiting_for: r.card.waitingFor ?? "",
      recheck_on: r.card.recheckOn as string,
      days_overdue: calendarDaysBetween(r.card.recheckOn as string, today),
    })),
    ...requests.map((r) => ({
      ...head(r),
      kind: "request" as const,
      from: person(r.card.requesterId) ?? unknownPerson(r.card.requesterId),
      asked_at: r.card.createdAt.toISOString(),
    })),
    ...mentions.map((r) => ({
      ...head(r),
      kind: "mention" as const,
      from: person(r.event.actorId) ?? unknownPerson(r.event.actorId),
      text: r.event.body ?? "",
      mentioned_at: r.event.createdAt.toISOString(),
    })),
    ...stale.map((r) => ({
      ...head(r),
      kind: "stale" as const,
      owner: person(r.card.ownerId),
      last_event_at: r.last.toISOString(),
      idle_business_days: r.idle,
    })),
  ];
}

/**
 * Events the person wrote that happened today (org timezone) on cards the viewer can read, newest
 * first. A day told late belongs to that day, not to today.
 */
async function recordedToday(
  ctx: Ctx,
  access: Access,
  target: Member,
  today: string,
): Promise<RecordedEvent[]> {
  const tz = access.org.timezone;
  const eventAt = eventAtSql(tz);
  const rows = await ctx.db
    .select({ event: cardEvent, card, project })
    .from(cardEvent)
    .innerJoin(card, eq(cardEvent.cardId, card.id))
    .innerJoin(project, eq(card.projectId, project.id))
    .where(
      and(
        eq(cardEvent.organizationId, ctx.actor.organizationId),
        eq(cardEvent.actorId, target.id),
        gte(eventAt, atParam(dayStart(today, tz))),
        lt(eventAt, atParam(dayStart(addDays(today, 1), tz))),
      ),
    )
    .orderBy(desc(eventAt), desc(cardEvent.createdAt), desc(cardEvent.id));

  const groups = new Map<string, { card: Card; project: Project; events: CardEvent[] }>();
  for (const r of rows) {
    if (!readsCard(access, r.card)) continue;
    const g = groups.get(r.card.id) ?? { card: r.card, project: r.project, events: [] };
    g.events.push(r.event);
    groups.set(r.card.id, g);
  }
  const owners = await peopleById(
    ctx.db,
    [...groups.values()].map((g) => g.card.ownerId),
  );
  const person = (id: string) => (id === target.id ? target.person : (owners.get(id) ?? unknownPerson(id)));

  return [...groups.values()]
    .flatMap((g) =>
      toFeedEvents(g.card, g.events, person, tz).map((event) => ({
        ref: refOf(g.project.slug, g.card.number),
        title: g.card.title,
        project: toProjectRef(g.project),
        event,
      })),
    )
    .sort((a, b) => b.event.at.localeCompare(a.event.at));
}

/**
 * Open cards the person follows and does not own or co-own, readable by the viewer, each with the latest
 * event written by someone else. Latest news first, at most FOLLOWING_LIMIT.
 */
async function followedCards(ctx: Ctx, access: Access, personId: string): Promise<FollowedCard[]> {
  const rows = await ctx.db
    .select({ card, project, since: cardFollow.createdAt })
    .from(cardFollow)
    .innerJoin(card, eq(cardFollow.cardId, card.id))
    .innerJoin(project, eq(card.projectId, project.id))
    .where(
      and(
        eq(cardFollow.organizationId, ctx.actor.organizationId),
        eq(cardFollow.userId, personId),
        inArray(card.status, [...OPEN_STATUSES]),
        sql`(${card.ownerId} is null or not ${responsibleSql(personId)})`,
      ),
    );
  const visible = rows.filter((r) => readsCard(access, r.card));
  if (visible.length === 0) return [];

  const latest = await ctx.db
    .selectDistinctOn([cardEvent.cardId])
    .from(cardEvent)
    .where(
      and(
        inArray(
          cardEvent.cardId,
          visible.map((r) => r.card.id),
        ),
        ne(cardEvent.actorId, personId),
      ),
    )
    .orderBy(cardEvent.cardId, desc(cardEvent.createdAt), desc(cardEvent.id));
  const latestBy = new Map(latest.map((e) => [e.cardId, e]));

  const people = await peopleById(ctx.db, [
    ...visible.map((r) => r.card.ownerId),
    ...latest.map((e) => e.actorId),
  ]);
  const person = (id: string) => people.get(id) ?? unknownPerson(id);

  return visible
    .map((r): FollowedCard => {
      const e = latestBy.get(r.card.id);
      return {
        ref: refOf(r.project.slug, r.card.number),
        title: r.card.title,
        status: r.card.status,
        project: toProjectRef(r.project),
        owner: r.card.ownerId ? person(r.card.ownerId) : null,
        following_since: r.since.toISOString(),
        latest_by_other: e ? (toFeedEvents(r.card, [e], person, access.org.timezone)[0] ?? null) : null,
      };
    })
    .sort((a, b) =>
      (b.latest_by_other?.at ?? b.following_since).localeCompare(a.latest_by_other?.at ?? a.following_since),
    )
    .slice(0, FOLLOWING_LIMIT);
}

/** The viewer's check-in state today: first check-in, latest check-out. Records nothing. */
async function checkState(ctx: Ctx, userId: string, today: string): Promise<PersonDayResponse["check"]> {
  const rows = await ctx.db
    .select({ kind: checkIn.kind, createdAt: checkIn.createdAt })
    .from(checkIn)
    .where(
      and(
        eq(checkIn.organizationId, ctx.actor.organizationId),
        eq(checkIn.userId, userId),
        eq(checkIn.day, today),
      ),
    )
    .orderBy(asc(checkIn.createdAt));
  const ins = rows.filter((r) => r.kind === "in");
  const outs = rows.filter((r) => r.kind === "out");
  return {
    checked_in_at: ins[0]?.createdAt.toISOString() ?? null,
    checked_out_at: outs.at(-1)?.createdAt.toISOString() ?? null,
  };
}

// ---------------------------------------------------------------- the team

/**
 * Org members the viewer shares a readable project with (the viewer always first), each with up
 * to two doing cards, a waiting count and their projects. No done counts, no ranking (A8).
 */
export async function listPeople(ctx: Ctx): Promise<PeopleResponse> {
  const access = await loadAccess(ctx);
  const viewer = await memberById(ctx, ctx.actor.userId);

  const members = await ctx.db
    .select({ id: user.id, handle: user.handle, displayName: user.displayName, avatarUrl: user.avatarUrl, kind: user.kind })
    .from(user)
    .innerJoin(orgMember, and(eq(orgMember.userId, user.id), eq(orgMember.organizationId, ctx.actor.organizationId)))
    .where(eq(user.organizationId, ctx.actor.organizationId));
  const projectsOf = await readableProjectsOf(
    ctx,
    access,
    members.map((m) => m.id),
  );
  const included = members.filter((m) => m.id === viewer.id || projectsOf.has(m.id));
  if (included.length === 0) return { viewer: viewer.person, people: [] };

  const rows = await ctx.db
    .select({ card, project, lastEventAt: lastEventAtSql(access.org.timezone) })
    .from(card)
    .innerJoin(project, eq(card.projectId, project.id))
    .where(
      and(
        eq(card.organizationId, ctx.actor.organizationId),
        inArray(card.status, ["doing", "waiting"]),
        or(
          inArray(
            card.ownerId,
            included.map((m) => m.id),
          ),
          sql`${card.coOwnerIds} && array[${sql.join(
            included.map((m) => sql`${m.id}`),
            sql`, `,
          )}]::uuid[]`,
        ),
      ),
    );
  const visible = rows
    .filter((r) => readsCard(access, r.card))
    .sort((a, b) => (b.lastEventAt ?? b.card.updatedAt).getTime() - (a.lastEventAt ?? a.card.updatedAt).getTime());

  const people = included.map((m): TeamRow & { _name: string } => {
    const theirs = visible.filter((r) => isResponsible(r.card, m.id));
    const doing = theirs.filter((r) => r.card.status === "doing");
    return {
      person: toPerson(m),
      doing: doing.slice(0, 2).map((r) => ({ ref: refOf(r.project.slug, r.card.number), title: r.card.title })),
      doing_count: doing.length,
      waiting_count: theirs.filter((r) => r.card.status === "waiting").length,
      projects: (projectsOf.get(m.id) ?? []).map(toProjectRef),
      _name: m.displayName.toLowerCase(),
    };
  });
  people.sort((a, b) =>
    a.person.handle === viewer.person.handle
      ? -1
      : b.person.handle === viewer.person.handle
        ? 1
        : a._name.localeCompare(b._name) || a.person.handle.localeCompare(b.person.handle),
  );
  return {
    viewer: viewer.person,
    people: people.map(({ _name, ...row }) => (void _name, row)),
  };
}
