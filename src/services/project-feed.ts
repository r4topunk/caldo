/**
 * Feed by project and card (docs/ui/ds/feed-v2.html): for a period, the cards that had events,
 * grouped by project, each with the one fact to show, its links and the period's events.
 *
 * Days are local days in the timezone (input, else the organization's). "Today" is the calendar
 * day of the ctx clock in that timezone; `day` covers [00:00, 24:00) of the date, `week` runs from
 * 00:00 on the Monday of the date's week to 24:00 of the date. An event belongs to the day it
 * happened (`happened_on`), not the day it was recorded. Six queries whatever the size: three for
 * access, projects, users, events.
 */
import { and, asc, desc, eq, exists, gte, inArray, lt, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { card, cardEvent, orgMember, project, user } from "@/db/schema";
import type { Card, CardEvent, Project } from "@/db/schema";
import {
  OUTCOMES,
  type FeedCard,
  type FeedCardEvent,
  type FeedFact,
  type FeedProject,
  type LinkChip,
  type Outcome,
  type ProjectFeedQuery,
  type ProjectFeedResponse,
} from "@/contracts";
import { decide } from "@/domain/can";
import { invalidValue, notFound } from "@/domain/errors";
import { describeLink } from "@/domain/link";
import { addDays, isIsoDay, isSize, todayIn } from "@/domain/size";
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
import { atParam, eventAtSql, eventDay } from "./events";

// ---------------------------------------------------------------- period

/** Monday of the ISO week of a `YYYY-MM-DD` day. */
export function mondayOf(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

// ---------------------------------------------------------------- event helpers

type Data = Record<string, unknown>;
const dataOf = (e: CardEvent): Data => (e.data as Data | null) ?? {};
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const asStatus = (v: unknown): Status | null =>
  typeof v === "string" && (STATUSES as readonly string[]).includes(v) ? (v as Status) : null;
const isUrl = (v: string | null): v is string => !!v && /^https?:\/\/\S+$/i.test(v.trim());
/** A list of people (co_owners) becomes "a, b"; an empty list "" (removed). */
const fieldValue = (v: unknown): string | number | boolean | null =>
  v === null || v === undefined
    ? null
    : typeof v === "string" || typeof v === "number" || typeof v === "boolean"
      ? v
      : Array.isArray(v) && v.every((x) => typeof x === "string")
        ? v.join(", ")
        : JSON.stringify(v);

const isQuickRecord = (e: CardEvent) => e.type === "created" && dataOf(e).status === "done";
const evidenceOf = (e: CardEvent) => str(dataOf(e).evidence) ?? str(e.body);

/** A request: open (inbox or todo) with an owner who is not the requester. */
export function isRequest(c: Pick<Card, "status" | "ownerId" | "requesterId">): boolean {
  return (c.status === "inbox" || c.status === "todo") && !!c.ownerId && c.ownerId !== c.requesterId;
}

/**
 * Feed entries of a card's events (newest first in, newest first out). A quick record (`created`
 * in done followed by its `done`) becomes one `recorded_done` entry.
 */
export function toFeedEvents(
  c: Card,
  events: CardEvent[],
  person: (id: string) => Person,
  /** The organization's timezone (`on` is a day in it). */
  timezone: string,
): FeedCardEvent[] {
  const out: FeedCardEvent[] = [];
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    const older = events[i + 1];
    const data = dataOf(e);
    const base = {
      id: e.id,
      at: e.createdAt.toISOString(),
      on: eventDay(e, timezone),
      actor: person(e.actorId),
      client: e.client,
    };
    const from = asStatus(data.from);
    const to = asStatus(data.to);
    switch (e.type) {
      case "created":
        if (isQuickRecord(e)) {
          out.push({ ...base, kind: "recorded_done", evidence: c.evidence, size: c.size });
        } else if (c.ownerId && c.ownerId !== e.actorId) {
          out.push({ ...base, kind: "requested", to: person(c.ownerId), status: asStatus(data.status) ?? "inbox" });
        } else {
          out.push({ ...base, kind: "created", status: asStatus(data.status) ?? "inbox" });
        }
        break;
      case "done":
        if (older && isQuickRecord(older)) {
          // Folded into the quick record's entry, which carries this event's evidence.
          const evidence = evidenceOf(e);
          const size = isSize(data.size) ? data.size : c.size;
          i += 1;
          out.push({
            id: older.id,
            at: base.at,
            on: base.on,
            actor: base.actor,
            client: base.client,
            kind: "recorded_done",
            evidence,
            size,
          });
          break;
        }
        out.push({ ...base, kind: "done", evidence: evidenceOf(e), size: isSize(data.size) ? data.size : null });
        break;
      case "status_changed":
        out.push(
          to === "doing"
            ? { ...base, kind: "started", from, done_when: str(data.done_when) }
            : { ...base, kind: "moved", from, to },
        );
        break;
      case "waiting_opened":
        out.push({ ...base, kind: "waiting", waiting_for: str(data.waiting_for), recheck_on: str(data.recheck_on) });
        break;
      case "waiting_closed":
        out.push({ ...base, kind: "waiting_closed", to, waiting_for: str(data.waiting_for) });
        break;
      case "reopened":
        out.push({ ...base, kind: "reopened", from, to });
        break;
      case "discarded":
        out.push({ ...base, kind: "discarded", reason: str(data.reason) ?? str(e.body) });
        break;
      case "update":
        out.push({ ...base, kind: "update", text: str(e.body), link: str(e.link) });
        break;
      case "field_changed":
        out.push({
          ...base,
          kind: "field_changed",
          field: str(data.field) ?? "",
          before: fieldValue(data.before),
          after: fieldValue(data.after),
        });
        break;
      default:
        out.push({ ...base, kind: "other", type: e.type, text: str(e.body) });
    }
  }
  return out;
}

/**
 * The one fact a row shows (events newest first): the wait for waiting; for doing, the latest of an
 * update text or "pronto quando"; the reason for discarded; the evidence sentence for done (a link
 * is a chip, not a fact); otherwise the latest update text, newer than the close for done.
 */
export function factOf(c: Card, events: CardEvent[]): FeedFact | null {
  const latestUpdate = (until = events.length): FeedFact | null => {
    for (const e of events.slice(0, until)) {
      const text = e.type === "update" ? str(e.body) : null;
      if (text) return { kind: "update", text };
    }
    return null;
  };
  switch (c.status) {
    case "waiting":
      if (c.recheckOn) return { kind: "waiting", waiting_for: c.waitingFor ?? "", recheck_on: c.recheckOn };
      return latestUpdate();
    case "doing":
      for (const e of events) {
        const data = dataOf(e);
        if (e.type === "update" && str(e.body)) return { kind: "update", text: str(e.body) as string };
        const doneWhen =
          e.type === "field_changed" && data.field === "done_when"
            ? str(data.after)
            : data.to === "doing" || (e.type === "created" && data.status === "doing")
              ? (str(data.done_when) ?? c.doneWhen)
              : null;
        if (doneWhen) return { kind: "done_when", text: doneWhen };
      }
      return null;
    case "discarded": {
      const discard = events.find((e) => e.type === "discarded");
      const reason = discard ? (str(dataOf(discard).reason) ?? str(discard.body)) : null;
      return reason ? { kind: "discarded", reason } : latestUpdate();
    }
    case "done": {
      const closed = events.findIndex((e) => e.type === "done" || isQuickRecord(e));
      const evidence = closed >= 0 ? (evidenceOf(events[closed]) ?? c.evidence) : null;
      if (evidence && !isUrl(evidence)) return { kind: "evidence", text: evidence };
      return latestUpdate(closed >= 0 ? closed : events.length);
    }
    default:
      return latestUpdate();
  }
}

/** Every link of the events (newest first), deduplicated by URL; done evidence is flagged. */
export function linksOf(events: CardEvent[]): LinkChip[] {
  const links = new Map<string, LinkChip>();
  const add = (url: string, evidence: boolean) => {
    const key = url.trim();
    const known = links.get(key);
    if (known) {
      known.evidence ||= evidence;
      return;
    }
    links.set(key, { url: key, ...describeLink(key), evidence });
  };
  for (const e of events) {
    if (isUrl(e.link)) add(e.link, false);
    if (e.type === "done") {
      const evidence = evidenceOf(e);
      if (isUrl(evidence)) add(evidence, true);
    }
  }
  return [...links.values()];
}

// ---------------------------------------------------------------- service

export async function getFeedByProject(
  ctx: Ctx,
  input: ProjectFeedQuery = {},
): Promise<ProjectFeedResponse> {
  const access = await loadAccess(ctx);
  const { db } = ctx;
  const orgId = ctx.actor.organizationId;
  const me = ctx.actor.userId;

  const timezone = input.timezone ?? access.org.timezone;
  const today = todayIn(timezone, nowOf(ctx)); // throws invalid_value for an unknown timezone
  const period = input.period ?? "day";
  const to = input.date ?? today;
  if (!isIsoDay(to)) throw invalidValue(`Invalid day: ${to}. Use the format YYYY-MM-DD.`);
  const from = period === "week" ? mondayOf(to) : to;
  const start = dayStart(from, timezone);
  const end = dayStart(addDays(to, 1), timezone);

  const projects = await db
    .select()
    .from(project)
    .where(eq(project.organizationId, orgId))
    .orderBy(asc(project.name));
  const readable = (p: Project) => decide(access.actor, "read", resourceFor(access, p.id)) !== "no_access";

  const users = await db
    .select({ user, role: orgMember.role })
    .from(user)
    .leftJoin(orgMember, and(eq(orgMember.userId, user.id), eq(orgMember.organizationId, orgId)))
    .where(eq(user.organizationId, orgId))
    .orderBy(asc(user.displayName));
  const people = new Map(users.map((u) => [u.user.id, toPerson(u.user)]));
  const person = (id: string): Person => people.get(id) ?? { handle: id, name: id, avatar_url: null };

  // happened_on is an organization-timezone day, whatever timezone the period is read in.
  const orgTz = access.org.timezone;
  const eventAt = eventAtSql(orgTz);
  const conditions: SQL[] = [
    eq(cardEvent.organizationId, orgId),
    cardReadableSql(access),
    gte(eventAt, atParam(start)),
    lt(eventAt, atParam(end)),
  ];
  if (input.projects?.length) {
    const ids = input.projects.map((slug) => {
      const found = projects.find((p) => p.slug.toLowerCase() === slug.toLowerCase());
      if (!found || !readable(found)) throw notFound(`Project not found: ${slug}.`);
      return found.id;
    });
    conditions.push(inArray(card.projectId, ids));
  }
  if (input.people?.length) {
    const ids = input.people.map((handle) => {
      const wanted = handle.replace(/^@/, "").toLowerCase();
      const found = users.find((u) => u.user.handle.toLowerCase() === wanted);
      if (!found) throw notFound(`Person not found: ${handle}.`);
      return found.user.id;
    });
    const by = alias(cardEvent, "by_person");
    const byAt = eventAtSql(orgTz, by);
    conditions.push(
      exists(
        db
          .select({ id: by.id })
          .from(by)
          .where(
            and(
              eq(by.cardId, card.id),
              inArray(by.actorId, ids),
              gte(byAt, atParam(start)),
              lt(byAt, atParam(end)),
            ),
          ),
      ),
    );
  }

  const rows = await db
    .select({ event: cardEvent, card, project })
    .from(cardEvent)
    .innerJoin(card, eq(cardEvent.cardId, card.id))
    .innerJoin(project, eq(card.projectId, project.id))
    .where(and(...conditions))
    .orderBy(desc(eventAt), desc(cardEvent.createdAt), desc(cardEvent.id));

  // Group by project, then card, in order of first appearance (newest event first).
  const byProject = new Map<string, { project: Project; cards: Map<string, { card: Card; events: CardEvent[] }> }>();
  for (const row of rows) {
    let group = byProject.get(row.project.id);
    if (!group) {
      group = { project: row.project, cards: new Map() };
      byProject.set(row.project.id, group);
    }
    let entry = group.cards.get(row.card.id);
    if (!entry) {
      entry = { card: row.card, events: [] };
      group.cards.set(row.card.id, entry);
    }
    entry.events.push(row.event);
  }

  const distinctPeople = (ids: string[]) => [...new Set(ids)].map(person);

  const out: FeedProject[] = [...byProject.values()].map(({ project: p, cards }) => {
    const summary = Object.fromEntries(OUTCOMES.map((o) => [o, 0])) as Record<Outcome, number>;
    const feedCards: FeedCard[] = [...cards.values()].map(({ card: c, events }) => {
      const request = isRequest(c);
      const outcome: Outcome = request ? "request" : c.status;
      summary[outcome] += 1;
      const latest = events[0];
      return {
        ref: refOf(p.slug, c.number),
        title: c.title,
        status: c.status,
        outcome,
        request: request ? { from: person(c.requesterId), to: person(c.ownerId as string) } : null,
        latest_at: latest.createdAt.toISOString(),
        latest_by: person(latest.actorId),
        latest_client: latest.client,
        fact: factOf(c, events),
        links: linksOf(events),
        people: distinctPeople(events.map((e) => e.actorId)),
        events: toFeedEvents(c, events, person, orgTz),
      };
    });
    const allEvents = [...cards.values()].flatMap((entry) => entry.events);
    return {
      ...toProjectRef(p),
      latest_at: feedCards[0].latest_at,
      summary,
      people: distinctPeople(allEvents.map((e) => e.actorId)),
      cards: feedCards,
    };
  });

  return {
    period,
    from,
    to,
    timezone,
    viewer: person(me),
    projects: out,
    filters: {
      projects: projects.filter((p) => !p.archivedAt && readable(p)).map(toProjectRef),
      people: users.filter((u) => u.role !== null).map((u) => toPerson(u.user)),
    },
  };
}
