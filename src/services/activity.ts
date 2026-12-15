/**
 * Activity timeline (`/feed`, `GET /api/v1/feed/activity`): the period's events newest first, with
 * search, facets and ready-made views.
 *
 * The period is rolling and ends today in the organization timezone (today, 7 or 30 local days);
 * an event belongs to the day it happened (`eventAtSql`). One light query reads every readable
 * event of the period with the columns the filters need (the search and the link test run in
 * SQL); facet counts, views, totals and the cursor page are computed from those rows, so each
 * filter is written once. A second query loads the page's events in full. At ~150 events a week a
 * 30-day period is under a thousand light rows.
 *
 * A quick record (a card created directly in done) writes `created` then `done`; the timeline shows
 * it once, as the `done` event phrased "registrou como feito". The page groups events into moments
 * and bursts (components/feed/activity-moments.ts); the API returns them one by one.
 */
import { and, asc, eq, gte, inArray, lt, ne, sql, type SQL } from "drizzle-orm";
import { card, cardEvent, cardEventMention, cardFollow, orgMember, project, user, workstream } from "@/db/schema";
import type { Card, CardEvent, CardEventType, Project, Workstream } from "@/db/schema";
import {
  ACTIVITY_LIMIT_DEFAULT,
  ACTIVITY_LIMIT_MAX,
  ACTIVITY_TYPES,
  ACTIVITY_VIEWS,
  NO_WORKSTREAM,
  type ActivityEvent,
  type ActivityFacets,
  type ActivityPeriod,
  type ActivityQuery,
  type ActivityResponse,
  type ActivityType,
  type ActivityView,
  type LinkChip,
  type MarkActivitySeenInput,
} from "@/contracts";
import { decide, isResponsible } from "@/domain/can";
import { describeLink } from "@/domain/link";
import { OPEN_STATUSES } from "@/domain/open-card";
import { addDays, todayIn } from "@/domain/size";
import { STATUSES, type Status } from "@/domain/status";
import {
  type Ctx,
  type Person,
  cardReadableSql,
  dayStart,
  loadAccess,
  nowOf,
  refOf,
  resourceFor,
  toPerson,
  toProjectRef,
} from "./context";
import { atParam, eventAtSql } from "./events";
import { decodeCursor, encodeCursor } from "./feed";
import { toFeedEvents } from "./project-feed";
import { toWorkstreamRef } from "./workstreams";

// ---------------------------------------------------------------- pure helpers

const TYPE_GROUP: Record<CardEventType, ActivityType> = {
  update: "update",
  status_changed: "status",
  waiting_opened: "status",
  waiting_closed: "status",
  reopened: "status",
  triaged: "status",
  done: "done",
  created: "created",
  discarded: "discarded",
  field_changed: "other",
  subtask_added: "other",
  subtask_done: "other",
  reverted: "other",
};

/** The Tipo group of an event type. */
export function typeGroup(type: CardEventType): ActivityType {
  return TYPE_GROUP[type];
}

/** First local day of a period ending on `today`. */
export function periodStart(period: ActivityPeriod, today: string): string {
  return period === "today" ? today : addDays(today, period === "7d" ? -6 : -29);
}

/** `birch.site` → { project: "birch", slug: "site" }; the workstream slug never has a dot. */
export function splitWorkstreamValue(value: string): { project: string; slug: string } | null {
  const cut = value.lastIndexOf(".");
  if (cut <= 0 || cut === value.length - 1) return null;
  return { project: value.slice(0, cut).toLowerCase(), slug: value.slice(cut + 1).toLowerCase() };
}

/** `%`, `_` and `\` taken literally in an ILIKE pattern. */
export function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

const URL_IN_TEXT = /https?:\/\/[^\s<>()"']+/gi;
const isUrl = (v: unknown): v is string => typeof v === "string" && /^https?:\/\/\S+$/i.test(v.trim());
type Data = Record<string, unknown>;
const dataOf = (e: CardEvent): Data => (e.data as Data | null) ?? {};

/** The `done` event of a quick record (created directly in done): its `from` is null. */
function isQuickDone(e: CardEvent): boolean {
  const data = dataOf(e);
  return e.type === "done" && "from" in data && data.from === null;
}

/** Link chips of one event: its link, URL evidence and URLs in its text, deduplicated. */
export function eventLinks(e: Pick<CardEvent, "type" | "link" | "body" | "data">): LinkChip[] {
  const links = new Map<string, LinkChip>();
  const add = (url: string, evidence: boolean) => {
    const key = url.trim().replace(/[.,;:!?]+$/, "");
    const known = links.get(key);
    if (known) {
      known.evidence ||= evidence;
      return;
    }
    links.set(key, { url: key, ...describeLink(key), evidence });
  };
  const data = (e.data as Data | null) ?? {};
  if (isUrl(e.link)) add(e.link, false);
  if (e.type === "done") {
    const evidence = typeof data.evidence === "string" ? data.evidence : e.body;
    if (isUrl(evidence)) add(evidence, true);
  }
  for (const text of [e.body, typeof data.evidence === "string" ? data.evidence : null]) {
    for (const match of text?.matchAll(URL_IN_TEXT) ?? []) add(match[0], false);
  }
  return [...links.values()];
}

// ---------------------------------------------------------------- SQL pieces

/** Every word of `q` matches the card title, the ref, or the event text, link or evidence. */
function searchSql(q: string): SQL | null {
  const terms = q.trim().split(/\s+/).filter(Boolean).slice(0, 8);
  if (terms.length === 0) return null;
  const evidence = sql`coalesce(${cardEvent.data}->>'evidence', '')`;
  const ref = sql`(upper(${project.slug}) || '-' || ${card.number}::text)`;
  const parts = terms.map((term) => {
    const pattern = likePattern(term);
    const alternatives: SQL[] = [
      sql`${card.title} ilike ${pattern}`,
      sql`coalesce(${cardEvent.body}, '') ilike ${pattern}`,
      sql`coalesce(${cardEvent.link}, '') ilike ${pattern}`,
      sql`${evidence} ilike ${pattern}`,
    ];
    // A ref-shaped word (BIRCH-15) names one card; anything else matches refs as a substring.
    alternatives.push(
      /^[a-z0-9]+(?:-[a-z0-9]+)*-\d+$/i.test(term)
        ? sql`${ref} = ${term.toUpperCase()}`
        : sql`${ref} ilike ${pattern}`,
    );
    const number = /^#(\d{1,9})$/.exec(term)?.[1];
    if (number) {
      // #258: a pull request, issue or merge request number in a link.
      const re = `/(pull|pulls|issues|merge_requests)/${number}([^0-9]|$)`;
      alternatives.push(
        sql`coalesce(${cardEvent.link}, '') ~* ${re}`,
        sql`coalesce(${cardEvent.body}, '') ~* ${re}`,
        sql`${evidence} ~* ${re}`,
      );
    }
    return sql`(${sql.join(alternatives, sql` or `)})`;
  });
  return sql`(${sql.join(parts, sql` and `)})`;
}

const hasLinkSql = sql<boolean>`(coalesce(${cardEvent.link}, '') <> '' or coalesce(${cardEvent.body}, '') ~* 'https?://' or coalesce(${cardEvent.data}->>'evidence', '') ~* 'https?://')`;

/**
 * Events written by the portal import (client "migration") are history, not activity: the timeline
 * leaves them out. The card page still shows them.
 */
export const IMPORT_CLIENT = "migration";

/** The `created` half of a quick record: folded into its `done` event. */
const notQuickCreatedSql = sql`not (${cardEvent.type} = 'created' and coalesce(${cardEvent.data}->>'status', '') = 'done')`;

// ---------------------------------------------------------------- service

type Row = {
  id: string;
  at: Date;
  type: CardEventType;
  actorId: string;
  /** The actor and the people the event mentions: who the Pessoa filter finds it under. */
  peopleIds: string[];
  projectId: string;
  workstreamId: string | null;
  status: Status;
  ownerId: string | null;
  coOwnerIds: string[];
  requesterId: string;
  following: boolean;
  hasLink: boolean;
  matches: boolean;
};

type Facet = "project" | "workstream" | "person" | "type" | "status" | "view" | "q";
type Pred = (r: Row) => boolean;

const byCountThenName = <T extends { count: number }>(name: (x: T) => string) => (a: T, b: T) =>
  b.count - a.count || name(a).localeCompare(name(b), "pt-BR");

export async function getActivity(ctx: Ctx, input: ActivityQuery = {}): Promise<ActivityResponse> {
  const access = await loadAccess(ctx);
  const { db } = ctx;
  const orgId = ctx.actor.organizationId;
  const me = ctx.actor.userId;
  const tz = access.org.timezone;
  const period = input.period ?? "7d";
  const view: ActivityView = input.view ?? "all";
  const q = (input.q ?? "").trim();
  const limit = Math.min(input.limit ?? ACTIVITY_LIMIT_DEFAULT, ACTIVITY_LIMIT_MAX);
  const cursor = input.cursor ? decodeCursor(input.cursor) : null;

  const today = todayIn(tz, nowOf(ctx));
  const from = periodStart(period, today);
  const start = dayStart(from, tz);
  const end = dayStart(addDays(today, 1), tz);

  // ---- options: projects, people, workstreams of the selected projects
  const projects = await db
    .select()
    .from(project)
    .where(eq(project.organizationId, orgId))
    .orderBy(asc(project.name));
  const readable = (p: Project) => decide(access.actor, "read", resourceFor(access, p.id)) !== "no_access";
  const projectById = new Map(projects.map((p) => [p.id, p]));

  const users = await db
    .select({ user, role: orgMember.role, seenAt: orgMember.activitySeenAt })
    .from(user)
    .leftJoin(orgMember, and(eq(orgMember.userId, user.id), eq(orgMember.organizationId, orgId)))
    .where(eq(user.organizationId, orgId))
    .orderBy(asc(user.displayName));
  const people = new Map(users.map((u) => [u.user.id, toPerson(u.user)]));
  const person = (id: string): Person => people.get(id) ?? { handle: id, name: id, avatar_url: null };

  // ---- the applied filters; unknown or unreadable values are dropped
  const wantedProjects = new Set((input.projects ?? []).map((s) => s.toLowerCase()));
  const selectedProjects = projects.filter((p) => wantedProjects.has(p.slug.toLowerCase()) && readable(p));
  const projectIds = new Set(selectedProjects.map((p) => p.id));

  const workstreams: Workstream[] =
    projectIds.size > 0
      ? await db
          .select()
          .from(workstream)
          .where(inArray(workstream.projectId, [...projectIds]))
          .orderBy(asc(workstream.name))
      : [];
  const wsIds = new Set<string>();
  const noWsProjects = new Set<string>();
  const appliedWs: string[] = [];
  for (const value of input.workstreams ?? []) {
    const parts = splitWorkstreamValue(value);
    const proj = parts && selectedProjects.find((p) => p.slug.toLowerCase() === parts.project);
    if (!parts || !proj) continue;
    const canonical = `${proj.slug.toLowerCase()}.${parts.slug}`;
    if (appliedWs.includes(canonical)) continue;
    if (parts.slug === NO_WORKSTREAM) {
      noWsProjects.add(proj.id);
      appliedWs.push(canonical);
      continue;
    }
    const found = workstreams.find((w) => w.projectId === proj.id && w.slug === parts.slug);
    if (found) {
      wsIds.add(found.id);
      appliedWs.push(canonical);
    }
  }

  const wantedPeople = new Set((input.people ?? []).map((h) => h.replace(/^@/, "").toLowerCase()));
  const selectedPeople = users.filter((u) => wantedPeople.has(u.user.handle.toLowerCase()));
  const personIds = new Set(selectedPeople.map((u) => u.user.id));
  const types = new Set(input.types ?? []);
  const statuses = new Set(input.statuses ?? []);

  // ---- the light rows of the period
  const eventAt = eventAtSql(tz);
  const search = q ? searchSql(q) : null;
  const light = await db
    .select({
      id: cardEvent.id,
      at: eventAt,
      type: cardEvent.type,
      actorId: cardEvent.actorId,
      projectId: card.projectId,
      workstreamId: card.workstreamId,
      status: card.status,
      ownerId: card.ownerId,
      coOwnerIds: card.coOwnerIds,
      requesterId: card.requesterId,
      following: sql<boolean>`exists (select 1 from ${cardFollow} where ${cardFollow.cardId} = ${card.id} and ${cardFollow.userId} = ${me})`,
      hasLink: hasLinkSql,
      matches: search ? sql<boolean>`${search}` : sql<boolean>`true`,
    })
    .from(cardEvent)
    .innerJoin(card, eq(cardEvent.cardId, card.id))
    .innerJoin(project, eq(card.projectId, project.id))
    .where(
      and(
        eq(cardEvent.organizationId, orgId),
        cardReadableSql(access),
        gte(eventAt, atParam(start)),
        lt(eventAt, atParam(end)),
        notQuickCreatedSql,
        ne(cardEvent.client, IMPORT_CLIENT),
      ),
    );
  const mentions = await db
    .select({ eventId: cardEventMention.eventId, userId: cardEventMention.userId })
    .from(cardEventMention)
    .innerJoin(cardEvent, eq(cardEventMention.eventId, cardEvent.id))
    .where(and(eq(cardEvent.organizationId, orgId), gte(eventAt, atParam(start)), lt(eventAt, atParam(end))));
  const mentionedIn = new Map<string, string[]>();
  for (const m of mentions) mentionedIn.set(m.eventId, [...(mentionedIn.get(m.eventId) ?? []), m.userId]);
  // Millisecond instants, then id: the order the cursor walks (stable whatever the driver precision).
  const rows: Row[] = light
    .map((r) => ({
      ...r,
      peopleIds: [...new Set([r.actorId, ...(mentionedIn.get(r.id) ?? [])])],
      following: !!r.following,
      hasLink: !!r.hasLink,
      matches: !!r.matches,
    }))
    .sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));

  // ---- one predicate per facet
  const viewPred = (v: ActivityView): Pred => {
    switch (v) {
      case "all":
        return () => true;
      case "mine":
        return (r) => isResponsible(r, me);
      case "following":
        return (r) => r.following;
      case "requests":
        return (r) =>
          (OPEN_STATUSES as readonly string[]).includes(r.status) && isResponsible(r, me) && r.requesterId !== me;
      case "links":
        return (r) => r.hasLink;
    }
  };
  const preds: Partial<Record<Facet, Pred>> = {};
  if (projectIds.size > 0) preds.project = (r) => projectIds.has(r.projectId);
  if (wsIds.size > 0 || noWsProjects.size > 0)
    preds.workstream = (r) => (r.workstreamId ? wsIds.has(r.workstreamId) : noWsProjects.has(r.projectId));
  if (personIds.size > 0) preds.person = (r) => r.peopleIds.some((id) => personIds.has(id));
  if (types.size > 0) preds.type = (r) => types.has(typeGroup(r.type));
  if (statuses.size > 0) preds.status = (r) => statuses.has(r.status);
  if (view !== "all") preds.view = viewPred(view);
  if (search) preds.q = (r) => r.matches;

  const without = (facet: Facet | null) => {
    const active = Object.entries(preds).filter(([k]) => k !== facet).map(([, p]) => p);
    return rows.filter((r) => active.every((p) => p(r)));
  };
  const countBy = (list: Row[], key: (r: Row) => string) => {
    const counts = new Map<string, number>();
    for (const r of list) counts.set(key(r), (counts.get(key(r)) ?? 0) + 1);
    return counts;
  };

  // ---- facets
  const projectCounts = countBy(without("project"), (r) => r.projectId);
  const facetProjects = projects
    .filter((p) => projectCounts.has(p.id) || (readable(p) && !p.archivedAt))
    .map((p) => ({ ...toProjectRef(p), count: projectCounts.get(p.id) ?? 0, selected: projectIds.has(p.id) }))
    .sort(byCountThenName((x) => x.name));

  const wsCounts = countBy(without("workstream"), (r) => `${r.projectId}:${r.workstreamId ?? ""}`);
  const facetWorkstreams = selectedProjects.flatMap((p) => {
    const slug = p.slug.toLowerCase();
    const options: ActivityFacets["workstreams"] = workstreams
      .filter((w) => w.projectId === p.id && (!w.archivedAt || wsCounts.has(`${p.id}:${w.id}`)))
      .map((w) => ({
        project: slug,
        slug: w.slug,
        name: w.name,
        value: `${slug}.${w.slug}`,
        count: wsCounts.get(`${p.id}:${w.id}`) ?? 0,
        selected: wsIds.has(w.id),
      }))
      .sort(byCountThenName((x) => x.name ?? ""));
    options.push({
      project: slug,
      slug: NO_WORKSTREAM,
      name: null,
      value: `${slug}.${NO_WORKSTREAM}`,
      count: wsCounts.get(`${p.id}:`) ?? 0,
      selected: noWsProjects.has(p.id),
    });
    return options;
  });

  const personCounts = new Map<string, number>();
  for (const r of without("person"))
    for (const id of r.peopleIds) personCounts.set(id, (personCounts.get(id) ?? 0) + 1);
  const facetPeople = users
    .filter((u) => u.role !== null || personCounts.has(u.user.id))
    .map((u) => ({ ...toPerson(u.user), count: personCounts.get(u.user.id) ?? 0, selected: personIds.has(u.user.id) }))
    .sort(byCountThenName((x) => x.name));

  const typeCounts = countBy(without("type"), (r) => typeGroup(r.type));
  const facetTypes = ACTIVITY_TYPES.map((t) => ({ value: t, count: typeCounts.get(t) ?? 0, selected: types.has(t) })).sort(
    (a, b) => b.count - a.count || ACTIVITY_TYPES.indexOf(a.value) - ACTIVITY_TYPES.indexOf(b.value),
  );

  const statusCounts = countBy(without("status"), (r) => r.status);
  const facetStatuses = STATUSES.map((s) => ({ value: s, count: statusCounts.get(s) ?? 0, selected: statuses.has(s) })).sort(
    (a, b) => b.count - a.count || STATUSES.indexOf(a.value) - STATUSES.indexOf(b.value),
  );

  const forViews = without("view");
  const facetViews = ACTIVITY_VIEWS.map((v) => ({ value: v, count: forViews.filter(viewPred(v)).length }));

  const facets: ActivityFacets = {
    projects: facetProjects,
    workstreams: facetWorkstreams,
    people: facetPeople,
    types: facetTypes,
    statuses: facetStatuses,
    views: facetViews,
  };

  // ---- the page
  const matching = without(null);
  const after = cursor
    ? matching.filter((r) => {
        const t = r.at.getTime();
        const ct = Date.parse(cursor.t);
        return t < ct || (t === ct && r.id < cursor.id);
      })
    : matching;
  const pageRows = after.slice(0, limit);
  const events = await loadEvents(ctx, pageRows.map((r) => r.id), person, projectById, tz);
  const last = pageRows[pageRows.length - 1];

  return {
    period,
    from,
    to: today,
    timezone: tz,
    viewer: person(me),
    filters: {
      view,
      q,
      projects: selectedProjects.map((p) => p.slug.toLowerCase()),
      workstreams: appliedWs,
      people: selectedPeople.map((u) => u.user.handle.toLowerCase()),
      types: ACTIVITY_TYPES.filter((t) => types.has(t)),
      statuses: STATUSES.filter((s) => statuses.has(s)),
    },
    events,
    next_cursor:
      after.length > limit && last ? encodeCursor({ t: last.at.toISOString(), id: last.id }) : null,
    facets,
    totals: { period: rows.length, matching: matching.length },
    seen_at: users.find((u) => u.user.id === me)?.seenAt?.toISOString() ?? null,
  };
}

/**
 * Moves the viewer's "visto até aqui" line to `at` (the recorded time of the newest event the page
 * showed). It only moves forward, and never past now: an older tab or a skewed clock cannot undo
 * what a newer visit saw.
 */
export async function markActivitySeen(ctx: Ctx, input: MarkActivitySeenInput): Promise<{ seen_at: string | null }> {
  const now = nowOf(ctx);
  const wanted = new Date(input.at);
  const at = wanted.getTime() > now.getTime() ? now : wanted;
  const [row] = await ctx.db
    .update(orgMember)
    .set({ activitySeenAt: sql`greatest(coalesce(${orgMember.activitySeenAt}, ${atParam(at)}), ${atParam(at)})` })
    .where(and(eq(orgMember.organizationId, ctx.actor.organizationId), eq(orgMember.userId, ctx.actor.userId)))
    .returning({ seenAt: orgMember.activitySeenAt });
  return { seen_at: row?.seenAt?.toISOString() ?? null };
}

/** The page's events in full, in the order of `ids`. */
async function loadEvents(
  ctx: Ctx,
  ids: string[],
  person: (id: string) => Person,
  projectById: Map<string, Project>,
  tz: string,
): Promise<ActivityEvent[]> {
  if (ids.length === 0) return [];
  const rows = await ctx.db
    .select({ event: cardEvent, card, workstream })
    .from(cardEvent)
    .innerJoin(card, eq(cardEvent.cardId, card.id))
    .leftJoin(workstream, eq(card.workstreamId, workstream.id))
    .where(inArray(cardEvent.id, ids));
  const byId = new Map(rows.map((r) => [r.event.id, r]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const p = projectById.get(row.card.projectId) as Project;
    return [toActivityEvent(row.event, row.card, p, row.workstream, person, tz)];
  });
}

function toActivityEvent(
  e: CardEvent,
  c: Card,
  p: Project,
  ws: Workstream | null,
  person: (id: string) => Person,
  tz: string,
): ActivityEvent {
  let [entry] = toFeedEvents(c, [e], person, tz);
  if (entry.kind === "done" && isQuickDone(e)) entry = { ...entry, kind: "recorded_done" };
  return {
    id: e.id,
    type: e.type,
    group: typeGroup(e.type),
    ref: refOf(p.slug, c.number),
    card_title: c.title,
    card_status: c.status,
    card_owner: c.ownerId ? person(c.ownerId) : null,
    project: toProjectRef(p),
    workstream: ws ? toWorkstreamRef(ws) : null,
    entry,
    links: eventLinks(e),
  };
}
