/**
 * Objectives (spec "Objectives"): create, edit and close (MCP), the read-only mid-period review,
 * the check_in closing list, the card link checks, and the read models of the web pages.
 * A closed objective is final: no edit, no reopen.
 */
import { and, asc, count, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/types";
import { card, objective, objectiveEvent, orgMember, project, projectMember, user } from "@/db/schema";
import type { Card, Objective, ObjectiveEventType, Project } from "@/db/schema";
import type {
  CreateObjectiveInput,
  ObjectiveChoice,
  ObjectiveClosingSchema,
  ObjectiveItem,
  ObjectiveOutput,
  ObjectivePageInput,
  ObjectivePageResponse,
  ProjectObjectivesBlock,
  ProjectObjectivesQuery,
  ProjectObjectivesResponse,
  ReviewObjectivesInput,
  ReviewObjectivesOutput,
  UpdateObjectiveInput,
} from "@/contracts";
import type { z } from "zod";
import { authorize, can, decide } from "@/domain/can";
import { invalidValue, notFound } from "@/domain/errors";
import {
  OBJECTIVE_REVIEW_DAYS,
  checkPeriod,
  daysSince,
  isClosing,
  isStalled,
  objectiveRef,
  parseObjectiveRef,
  requiredText,
  resolvePeriod,
  validateObjectiveTitle,
} from "@/domain/objective";
import { OPEN_STATUSES, overdueDays, staleIdleDays } from "@/domain/open-card";
import { addDays, dayIn, isIsoDay, todayIn } from "@/domain/size";
import {
  type Access,
  type NamedPerson,
  type Ctx,
  type Person,
  dayStart,
  findProject,
  findUserByDisplayName,
  findUserByHandle,
  handlesById,
  loadAccess,
  notForeignPersonalSql,
  nowOf,
  peopleById,
  personNotFound,
  refOf,
  resourceFor,
  sortPeople,
  toProjectRef,
  validPeopleSentence,
} from "./context";
import { lastEventAtSql } from "./events";

// ---------------------------------------------------------------- lookups

/** Objective by ref within the organization, or `not_found`. Authorization is the caller's job. */
export async function findObjectiveByRef(
  ctx: Ctx,
  ref: string,
): Promise<{ objective: Objective; project: Project }> {
  const parsed = parseObjectiveRef(ref);
  if (!parsed) throw notFound(`Objective not found: ${ref}.`);
  const [row] = await ctx.db
    .select({ objective, project })
    .from(objective)
    .innerJoin(project, eq(objective.projectId, project.id))
    .where(
      and(
        eq(project.organizationId, ctx.actor.organizationId),
        sql`lower(${project.slug}) = lower(${parsed.slug})`,
        eq(objective.number, parsed.number),
        notForeignPersonalSql(ctx),
      ),
    );
  if (!row) throw notFound(`Objective not found: ${ref}.`);
  return row;
}

/** `not_found` unless the actor reads the project (viewer and above; card roles do not count). */
function requireProjectRead(access: Access, p: Project, what: string): void {
  if (decide(access.actor, "read", resourceFor(access, p.id)) === "no_access") {
    throw notFound(`${what} not found: ${p.slug}.`);
  }
}

/** The project's active objectives, by number. */
async function activeRows(db: Db, projectId: string): Promise<Objective[]> {
  return db
    .select()
    .from(objective)
    .where(and(eq(objective.projectId, projectId), eq(objective.status, "active")))
    .orderBy(asc(objective.number));
}

/** search_cards with project: the active objectives, the only values a card link accepts. */
export async function activeObjectiveChoices(db: Db, p: Pick<Project, "id" | "slug">): Promise<ObjectiveChoice[]> {
  const rows = await activeRows(db, p.id);
  const handles = await handlesById(db, rows.map((o) => o.ownerId));
  return rows.map((o) => ({
    ref: objectiveRef(p.slug, o.number),
    title: o.title,
    owner: handles.get(o.ownerId) ?? o.ownerId,
    period_end: o.periodEnd,
  }));
}

/** "Active objectives of SOLAR: SOLAR-O1 (Infra…), SOLAR-O2 (…)." or "SOLAR has no active objectives." */
async function activeSentence(db: Db, p: Pick<Project, "id" | "slug">): Promise<string> {
  const choices = await activeObjectiveChoices(db, p);
  const name = p.slug.toUpperCase();
  if (choices.length === 0) return `${name} has no active objectives.`;
  return `Active objectives of ${name}: ${choices.map((c) => `${c.ref} (${c.title})`).join(", ")}.`;
}

/** A typed objective title as compared to stored titles: no accents, lower case, single spaces. */
function normalizeObjectiveTitle(typed: string): string {
  return typed.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ");
}

/**
 * For a card write: an active objective of the card's own project, typed as its ref ("SOLAR-O1"),
 * its short ref within the project ("O1") or its title (unique among the active ones, ignoring case
 * and accents). Anything else (unknown, closed, another project's, an ambiguous title) is
 * `invalid_value` listing the project's active objectives.
 *
 * Pass the card write's transaction as `db`: the chosen row is read `FOR SHARE`, so a concurrent
 * `update_objective` (which closes under `FOR UPDATE`) waits for the link to commit, or the link
 * sees the objective closed.
 */
export async function objectiveForCard(db: Db, p: Pick<Project, "id" | "slug">, typed: string): Promise<Objective> {
  const text = typed.trim();
  const full = parseObjectiveRef(text);
  // "O1" is the short ref within the card's project.
  const short = /^[Oo]\d+$/.test(text) ? parseObjectiveRef(`${p.slug}-${text}`) : null;
  let what = `Objective not found: ${text}.`;
  let number: number | null = null;
  if (full && full.slug.toLowerCase() !== p.slug.toLowerCase()) {
    what = `Objective ${text.toUpperCase()} does not belong to project ${p.slug.toUpperCase()}: a card can only advance objectives of its own project.`;
  } else if (full) {
    number = full.number;
  } else if (short) {
    number = short.number;
  } else {
    const wanted = normalizeObjectiveTitle(text);
    const matches = (await activeRows(db, p.id)).filter((o) => normalizeObjectiveTitle(o.title) === wanted);
    if (matches.length === 1) number = matches[0].number;
    if (matches.length > 1) {
      what = `More than one active objective is named "${text}": use the ref.`;
    }
  }
  if (number !== null) {
    const [row] = await db
      .select()
      .from(objective)
      .where(and(eq(objective.projectId, p.id), eq(objective.number, number)))
      .for("share");
    if (row && row.status === "active") return row;
    if (row) what = `Objective ${objectiveRef(p.slug, row.number)} is closed.`;
    else what = `Objective not found: ${objectiveRef(p.slug, number)}.`;
  }
  throw invalidValue(`${what} ${await activeSentence(db, p)}`);
}

/** Objective id -> row, for labeling cards. */
export async function objectivesById(db: Db, ids: (string | null | undefined)[]): Promise<Map<string, Objective>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (wanted.length === 0) return new Map();
  const rows = await db.select().from(objective).where(inArray(objective.id, wanted));
  return new Map(rows.map((o) => [o.id, o]));
}

// ---------------------------------------------------------------- output

export function toObjectiveOutput(o: Objective, projectSlug: string, handles: Map<string, string>): ObjectiveOutput {
  const handle = (id: string) => handles.get(id) ?? id;
  return {
    ref: objectiveRef(projectSlug, o.number),
    project: projectSlug,
    title: o.title,
    measure: o.measure,
    owner: handle(o.ownerId),
    period_start: o.periodStart,
    period_end: o.periodEnd,
    status: o.status,
    outcome: o.outcome,
    close_note: o.closeNote,
    close_link: o.closeLink,
    closed_at: o.closedAt?.toISOString() ?? null,
    closed_by: o.closedById ? handle(o.closedById) : null,
    created_by: handle(o.createdById),
    created_via: o.createdVia,
    created_at: o.createdAt.toISOString(),
    updated_at: o.updatedAt.toISOString(),
  };
}

async function objectiveOutput(db: Db, id: string, projectSlug: string): Promise<ObjectiveOutput> {
  const [row] = await db.select().from(objective).where(eq(objective.id, id));
  const handles = await handlesById(db, [row.ownerId, row.createdById, row.closedById]);
  return toObjectiveOutput(row, projectSlug, handles);
}

// ---------------------------------------------------------------- events

/** The single place that writes `objective_event`. Pass the transaction as `db` inside one. */
async function appendObjectiveEvent(
  db: Db,
  ctx: Ctx,
  input: { objectiveId: string; type: ObjectiveEventType; data: Record<string, unknown>; at: Date },
): Promise<void> {
  // Keep each objective's history strictly ordered, even when several events share one instant.
  const [last] = await db
    .select({ createdAt: objectiveEvent.createdAt })
    .from(objectiveEvent)
    .where(eq(objectiveEvent.objectiveId, input.objectiveId))
    .orderBy(desc(objectiveEvent.createdAt))
    .limit(1);
  const at = last && input.at.getTime() <= last.createdAt.getTime() ? new Date(last.createdAt.getTime() + 1) : input.at;
  await db.insert(objectiveEvent).values({
    organizationId: ctx.actor.organizationId,
    objectiveId: input.objectiveId,
    actorId: ctx.actor.userId,
    client: ctx.actor.client,
    type: input.type,
    data: input.data,
    createdAt: at,
  });
}

// ---------------------------------------------------------------- writes

/**
 * People who can own an objective of the project: whoever can manage its objectives per `can()`
 * (project member or lead, org admin; the owner of a personal project). The owner gives the
 * closing verdict, so a viewer cannot be one.
 */
async function objectiveManagers(ctx: Ctx, p: Project): Promise<(NamedPerson & { id: string })[]> {
  const rows = await ctx.db
    .select({
      id: user.id,
      handle: user.handle,
      displayName: user.displayName,
      orgRole: orgMember.role,
      projectRole: projectMember.role,
    })
    .from(user)
    .innerJoin(
      orgMember,
      and(eq(orgMember.userId, user.id), eq(orgMember.organizationId, ctx.actor.organizationId)),
    )
    .leftJoin(projectMember, and(eq(projectMember.userId, user.id), eq(projectMember.projectId, p.id)))
    .where(eq(user.organizationId, ctx.actor.organizationId));
  return sortPeople(
    rows.filter((r) =>
      can({ userId: r.id, orgRole: r.orgRole }, "manage_objectives", {
        projectRole: r.projectRole,
        personalOwnerId: p.personalOwnerId,
      }),
    ),
  );
}

/** Owner of an objective: a person by handle or unique display name who can manage the project's objectives. */
async function resolveOwner(ctx: Ctx, p: Project, typed: string): Promise<{ id: string; handle: string }> {
  const found = (await findUserByHandle(ctx, typed)) ?? (await findUserByDisplayName(ctx, typed));
  const eligible = await objectiveManagers(ctx, p);
  if (!found) {
    throw invalidValue(`${await personNotFound(ctx, "owner", typed)} ${validPeopleSentence(eligible)}`);
  }
  if (!eligible.some((e) => e.id === found.id)) {
    throw invalidValue(
      `The objective owner gives the verdict on closing, so they must be able to manage the project's objectives (member, lead or admin; not viewer): @${found.handle} cannot be an owner in ${p.slug}. ${validPeopleSentence(eligible)}`,
    );
  }
  return found;
}

/**
 * `create_objective`. Numbers come from `project.objective_seq`, incremented inside the
 * transaction. The period defaults to the current calendar month in the organization timezone.
 */
export async function createObjective(ctx: Ctx, input: CreateObjectiveInput): Promise<ObjectiveOutput> {
  const access = await loadAccess(ctx);
  const p = await findProject(ctx, input.project);
  requireProjectRead(access, p, "Project");
  authorize(access.actor, "manage_objectives", resourceFor(access, p.id));
  const now = nowOf(ctx);
  const today = todayIn(access.org.timezone, now);

  const title = validateObjectiveTitle(input.title);
  const measure = requiredText(input.measure, "measure");
  const owner = await resolveOwner(ctx, p, input.owner);
  const period = resolvePeriod({ periodStart: input.period_start, periodEnd: input.period_end }, today);

  const id = await ctx.db.transaction(async (tx) => {
    const [seq] = await tx
      .update(project)
      .set({ objectiveSeq: sql`${project.objectiveSeq} + 1` })
      .where(eq(project.id, p.id))
      .returning({ objectiveSeq: project.objectiveSeq });
    const [row] = await tx
      .insert(objective)
      .values({
        organizationId: ctx.actor.organizationId,
        projectId: p.id,
        number: seq.objectiveSeq,
        title,
        measure,
        ownerId: owner.id,
        periodStart: period.start,
        periodEnd: period.end,
        createdById: ctx.actor.userId,
        createdVia: ctx.actor.client,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    await appendObjectiveEvent(tx, ctx, {
      objectiveId: row.id,
      type: "created",
      data: { title, measure, owner: owner.handle, period_start: period.start, period_end: period.end },
      at: now,
    });
    return row.id;
  });
  return objectiveOutput(ctx.db, id, p.slug);
}

const CLOSED_IS_FINAL =
  "A closed objective cannot be edited or reopened. If the goal continues, create a new objective.";

/**
 * `update_objective`: edits title, measure, owner or period_end (one `field_changed` event per
 * changed field), or closes it with the owner's verdict (one `closed` event). Not both at once.
 * A closed objective is final.
 */
export async function updateObjective(ctx: Ctx, input: UpdateObjectiveInput): Promise<ObjectiveOutput> {
  return ctx.db.transaction(async (tx) => {
    const locked: Ctx = { ...ctx, db: tx };
    const found = await findObjectiveByRef(locked, input.ref);
    await tx.select({ id: objective.id }).from(objective).where(eq(objective.id, found.objective.id)).for("update");
    return updateObjectiveLocked(locked, input);
  });
}

async function updateObjectiveLocked(ctx: Ctx, input: UpdateObjectiveInput): Promise<ObjectiveOutput> {
  const access = await loadAccess(ctx);
  const { objective: current, project: p } = await findObjectiveByRef(ctx, input.ref);
  requireProjectRead(access, p, "Project");
  authorize(access.actor, "manage_objectives", resourceFor(access, p.id));
  if (current.status === "closed") throw invalidValue(CLOSED_IS_FINAL);
  const now = nowOf(ctx);
  const edits = [input.title, input.measure, input.owner, input.period_end].some((v) => v !== undefined);

  if (input.close) {
    if (edits) {
      throw invalidValue("Close the objective or edit its fields, not both in the same call.");
    }
    const note = requiredText(input.close.note, "close.note");
    const link = input.close.link ?? null;
    await ctx.db
      .update(objective)
      .set({
        status: "closed",
        outcome: input.close.outcome,
        closeNote: note,
        closeLink: link,
        closedAt: now,
        closedById: ctx.actor.userId,
        updatedAt: now,
      })
      .where(eq(objective.id, current.id));
    await appendObjectiveEvent(ctx.db, ctx, {
      objectiveId: current.id,
      type: "closed",
      data: { outcome: input.close.outcome, note, link },
      at: now,
    });
    return objectiveOutput(ctx.db, current.id, p.slug);
  }

  const patch: Partial<Objective> = {};
  const changes: { field: string; before: unknown; after: unknown }[] = [];
  const track = <K extends keyof Objective>(column: K, field: string, after: Objective[K], show = (v: unknown) => v) => {
    if (current[column] === after) return;
    patch[column] = after;
    changes.push({ field, before: show(current[column]), after: show(after) });
  };
  if (input.title !== undefined) track("title", "title", validateObjectiveTitle(input.title));
  if (input.measure !== undefined) track("measure", "measure", requiredText(input.measure, "measure"));
  if (input.owner !== undefined) {
    const owner = await resolveOwner(ctx, p, input.owner);
    const handles = await handlesById(ctx.db, [current.ownerId]);
    handles.set(owner.id, owner.handle);
    track("ownerId", "owner", owner.id, (v) => handles.get(v as string) ?? v);
  }
  if (input.period_end !== undefined) {
    if (!isIsoDay(input.period_end)) {
      throw invalidValue(`Invalid period_end: ${input.period_end}. Use the format YYYY-MM-DD.`);
    }
    checkPeriod(current.periodStart, input.period_end);
    track("periodEnd", "period_end", input.period_end);
  }

  if (changes.length > 0) {
    await ctx.db
      .update(objective)
      .set({ ...patch, updatedAt: now })
      .where(eq(objective.id, current.id));
    for (const change of changes) {
      await appendObjectiveEvent(ctx.db, ctx, {
        objectiveId: current.id,
        type: "field_changed",
        data: change,
        at: now,
      });
    }
  }
  return objectiveOutput(ctx.db, current.id, p.slug);
}

// ---------------------------------------------------------------- linked cards

type Linked = { card: Card; last: Date };

/** Cards linked to the given objectives, each with its latest event (updated_at without one). */
async function linkedCards(db: Db, timezone: string, ids: string[]): Promise<Map<string, Linked[]>> {
  const byObjective = new Map<string, Linked[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return byObjective;
  const rows = await db
    .select({ card, lastEventAt: lastEventAtSql(timezone) })
    .from(card)
    .where(inArray(card.objectiveId, ids))
    .orderBy(desc(card.number));
  for (const r of rows) byObjective.get(r.card.objectiveId as string)?.push({ card: r.card, last: r.lastEventAt ?? r.card.updatedAt });
  return byObjective;
}

const isOpen = (c: Card) => (OPEN_STATUSES as readonly string[]).includes(c.status);
const doneAtOf = (c: Card) => c.doneAt ?? c.updatedAt;

/** Latest linked event, idle days (since creation without one) and the stalled flag. */
function movement(o: Objective, linked: Linked[], timezone: string, today: string) {
  const last = linked.reduce<Date | null>((max, l) => (!max || l.last > max ? l.last : max), null);
  const idle = daysSince(dayIn(timezone, last ?? o.createdAt), today);
  return { last, idle, stalled: isStalled(o.status, idle) };
}

type Opts = { timezone: string; today: string; staleDays: number };

function toItem(o: Objective, slug: string, linked: Linked[], person: (id: string) => Person, opts: Opts): ObjectiveItem {
  const m = movement(o, linked, opts.timezone, opts.today);
  return {
    ref: objectiveRef(slug, o.number),
    title: o.title,
    measure: o.measure,
    owner: person(o.ownerId),
    period_start: o.periodStart,
    period_end: o.periodEnd,
    status: o.status,
    outcome: o.outcome,
    close_note: o.closeNote,
    close_link: o.closeLink,
    closed_at: o.closedAt?.toISOString() ?? null,
    closed_by: o.closedById ? person(o.closedById) : null,
    done_count: linked.filter((l) => l.card.status === "done").length,
    open_count: linked.filter((l) => isOpen(l.card)).length,
    last_event_at: m.last?.toISOString() ?? null,
    idle_days: m.idle,
    stalled: m.stalled,
    closing: isClosing(o, opts.today),
  };
}

/** Open first (by latest event), then done (latest first), then discarded. */
function sortLinked(linked: Linked[]): Linked[] {
  const rank = (c: Card) => (isOpen(c) ? 0 : c.status === "done" ? 1 : 2);
  return [...linked].sort(
    (a, b) =>
      rank(a.card) - rank(b.card) ||
      (a.card.status === "done" && b.card.status === "done"
        ? doneAtOf(b.card).getTime() - doneAtOf(a.card).getTime()
        : b.last.getTime() - a.last.getTime()),
  );
}

function toObjectiveCard(l: Linked, slug: string, person: (id: string) => Person) {
  return {
    ref: refOf(slug, l.card.number),
    title: l.card.title,
    status: l.card.status,
    owner: l.card.ownerId ? person(l.card.ownerId) : null,
    size: l.card.size,
    done_at: l.card.status === "done" ? doneAtOf(l.card).toISOString() : null,
    last_event_at: l.last.toISOString(),
  };
}

async function personLookup(db: Db, ids: (string | null | undefined)[]) {
  const people = await peopleById(db, ids);
  return (id: string): Person => people.get(id) ?? { handle: id, name: id, avatar_url: null };
}

// ---------------------------------------------------------------- review (read-only)

/**
 * `review_objectives`: the mid-period check. Read-only. For each active objective (and each closed
 * in the window): linked cards done in the window, linked open cards, days since the latest
 * linked event; then "Without objective" (cards done in the window without an objective) and the
 * stalled objectives. Default window: the last 14 days, today included.
 */
export async function reviewObjectives(ctx: Ctx, input: ReviewObjectivesInput): Promise<ReviewObjectivesOutput> {
  const access = await loadAccess(ctx);
  const p = await findProject(ctx, input.project);
  requireProjectRead(access, p, "Project");
  const tz = access.org.timezone;
  const today = todayIn(tz, nowOf(ctx));
  const to = input.to ?? today;
  const from = input.from ?? addDays(to, -(OBJECTIVE_REVIEW_DAYS - 1));
  for (const [field, value] of [["from", from], ["to", to]] as const) {
    if (!isIsoDay(value)) throw invalidValue(`Invalid ${field}: ${value}. Use the format YYYY-MM-DD.`);
  }
  if (from > to) throw invalidValue(`from (${from}) cannot be after to (${to}).`);
  const start = dayStart(from, tz);
  const end = dayStart(addDays(to, 1), tz);
  const inWindow = (at: Date) => at >= start && at < end;

  const rows = await ctx.db
    .select()
    .from(objective)
    .where(
      and(
        eq(objective.projectId, p.id),
        or(
          eq(objective.status, "active"),
          and(
            sql`${objective.closedAt} >= ${start.toISOString()}`,
            sql`${objective.closedAt} < ${end.toISOString()}`,
          ),
        ),
      ),
    )
    // Active first, then those closed in the window; each by number.
    .orderBy(sql`${objective.status} = 'closed'`, asc(objective.number));
  const linked = await linkedCards(ctx.db, tz, rows.map((o) => o.id));
  const unlinkedDone = (
    await ctx.db
      .select()
      .from(card)
      .where(and(eq(card.projectId, p.id), isNull(card.objectiveId), eq(card.status, "done")))
  )
    .filter((c) => inWindow(doneAtOf(c)))
    .sort((a, b) => doneAtOf(b).getTime() - doneAtOf(a).getTime());

  const handles = await handlesById(ctx.db, [
    ...rows.map((o) => o.ownerId),
    ...[...linked.values()].flat().map((l) => l.card.ownerId),
    ...unlinkedDone.map((c) => c.ownerId),
  ]);
  const handle = (id: string | null) => (id ? (handles.get(id) ?? id) : null);
  const doneRow = (c: Card) => ({
    ref: refOf(p.slug, c.number),
    title: c.title,
    owner: handle(c.ownerId),
    size: c.size,
    evidence: c.evidence,
    done_at: doneAtOf(c).toISOString(),
  });

  const objectives = rows.map((o) => {
    const cards = linked.get(o.id) ?? [];
    const done = cards
      .filter((l) => l.card.status === "done" && inWindow(doneAtOf(l.card)))
      .sort((a, b) => doneAtOf(b.card).getTime() - doneAtOf(a.card).getTime())
      .map((l) => doneRow(l.card));
    const open = cards
      .filter((l) => isOpen(l.card))
      .sort((a, b) => b.last.getTime() - a.last.getTime())
      .map((l) => ({
        ref: refOf(p.slug, l.card.number),
        title: l.card.title,
        status: l.card.status,
        owner: handle(l.card.ownerId),
        last_event_at: l.last.toISOString(),
        stale: staleIdleDays(l.card, tz, l.last, today, access.org.staleDays) !== null,
        overdue: overdueDays(l.card, today) !== null,
      }));
    const m = movement(o, cards, tz, today);
    return {
      ref: objectiveRef(p.slug, o.number),
      title: o.title,
      measure: o.measure,
      owner: handle(o.ownerId) as string,
      period_start: o.periodStart,
      period_end: o.periodEnd,
      status: o.status,
      outcome: o.outcome,
      done,
      open,
      counts: {
        done: done.length,
        open: open.length,
        waiting: open.filter((c) => c.status === "waiting").length,
        stale: open.filter((c) => c.stale).length,
      },
      last_event_at: m.last?.toISOString() ?? null,
      idle_days: m.idle,
      stalled: m.stalled,
    };
  });

  return {
    project: p.slug,
    from,
    to,
    today,
    objectives,
    without_objective: { count: unlinkedDone.length, cards: unlinkedDone.map(doneRow) },
    stalled: objectives.filter((o) => o.stalled).map((o) => o.ref),
  };
}

// ---------------------------------------------------------------- check_in

/** check_in `objectives_closing`: active objectives the actor owns whose last day has come. */
export async function objectivesClosing(
  ctx: Ctx,
  access: Access,
  today: string,
): Promise<z.infer<typeof ObjectiveClosingSchema>[]> {
  const rows = await ctx.db
    .select({ objective, project })
    .from(objective)
    .innerJoin(project, eq(objective.projectId, project.id))
    .where(
      and(
        eq(objective.organizationId, ctx.actor.organizationId),
        eq(objective.ownerId, ctx.actor.userId),
        eq(objective.status, "active"),
        sql`${objective.periodEnd} <= ${today}`,
        notForeignPersonalSql(ctx),
      ),
    )
    .orderBy(asc(objective.periodEnd), asc(project.slug), asc(objective.number));
  const readable = rows.filter((r) => decide(access.actor, "read", resourceFor(access, r.project.id)) !== "no_access");
  const linked = await linkedCards(ctx.db, access.org.timezone, readable.map((r) => r.objective.id));
  return readable.map(({ objective: o, project: p }) => {
    const cards = linked.get(o.id) ?? [];
    return {
      ref: objectiveRef(p.slug, o.number),
      project: p.slug,
      title: o.title,
      measure: o.measure,
      period_start: o.periodStart,
      period_end: o.periodEnd,
      done_count: cards.filter((l) => l.card.status === "done").length,
      open_count: cards.filter((l) => isOpen(l.card)).length,
    };
  });
}

// ---------------------------------------------------------------- web read models

/**
 * The objectives block of the Projeto head: active objectives with reference counts and last
 * movement, the "Without objective" counts (open, and done in the last 14 days), the closed count.
 */
export async function projectObjectivesBlock(
  ctx: Ctx,
  p: Project,
  opts: Opts,
  person: (id: string) => Person,
): Promise<ProjectObjectivesBlock> {
  const active = await activeRows(ctx.db, p.id);
  const linked = await linkedCards(ctx.db, opts.timezone, active.map((o) => o.id));
  const extra = await peopleById(ctx.db, active.map((o) => o.ownerId));
  const who = (id: string) => extra.get(id) ?? person(id);
  const from = addDays(opts.today, -(OBJECTIVE_REVIEW_DAYS - 1));
  const unlinked = and(eq(card.projectId, p.id), isNull(card.objectiveId)) as SQL;
  const [open] = await ctx.db
    .select({ n: count() })
    .from(card)
    .where(and(unlinked, inArray(card.status, [...OPEN_STATUSES])));
  const [done] = await ctx.db
    .select({ n: count() })
    .from(card)
    .where(
      and(
        unlinked,
        eq(card.status, "done"),
        sql`coalesce(${card.doneAt}, ${card.updatedAt}) >= ${dayStart(from, opts.timezone).toISOString()}`,
      ),
    );
  const [closed] = await ctx.db
    .select({ n: count() })
    .from(objective)
    .where(and(eq(objective.projectId, p.id), eq(objective.status, "closed")));
  return {
    active: active.map((o) => toItem(o, p.slug, linked.get(o.id) ?? [], who, opts)),
    without_objective: {
      open_count: Number(open?.n ?? 0),
      done_count: Number(done?.n ?? 0),
      from,
      to: opts.today,
    },
    closed_count: Number(closed?.n ?? 0),
  };
}

/** `GET /projects/:slug/objectives`: the project's objectives with their linked cards. */
export async function listProjectObjectives(
  ctx: Ctx,
  input: ProjectObjectivesQuery,
): Promise<ProjectObjectivesResponse> {
  const access = await loadAccess(ctx);
  const p = await findProject(ctx, input.slug);
  requireProjectRead(access, p, "Project");
  const tz = access.org.timezone;
  const opts = { timezone: tz, today: todayIn(tz, nowOf(ctx)), staleDays: access.org.staleDays };
  const rows = await ctx.db
    .select()
    .from(objective)
    .where(and(eq(objective.projectId, p.id), input.status ? eq(objective.status, input.status) : undefined));
  rows.sort((a, b) =>
    a.status !== b.status
      ? a.status === "active"
        ? -1
        : 1
      : a.status === "active"
        ? a.number - b.number
        : (b.closedAt?.getTime() ?? 0) - (a.closedAt?.getTime() ?? 0) || b.number - a.number,
  );
  const linked = await linkedCards(ctx.db, tz, rows.map((o) => o.id));
  const person = await personLookup(ctx.db, [
    ...rows.flatMap((o) => [o.ownerId, o.closedById]),
    ...[...linked.values()].flat().map((l) => l.card.ownerId),
  ]);
  return {
    project: toProjectRef(p),
    timezone: tz,
    today: opts.today,
    objectives: rows.map((o) => {
      const cards = linked.get(o.id) ?? [];
      return {
        ...toItem(o, p.slug, cards, person, opts),
        cards: sortLinked(cards).map((l) => toObjectiveCard(l, p.slug, person)),
      };
    }),
  };
}

/** `GET /objectives/:ref`: one objective, its linked cards and its history. */
export async function getObjectivePage(ctx: Ctx, input: ObjectivePageInput): Promise<ObjectivePageResponse> {
  const access = await loadAccess(ctx);
  const { objective: o, project: p } = await findObjectiveByRef(ctx, input.ref);
  if (decide(access.actor, "read", resourceFor(access, p.id)) === "no_access") {
    throw notFound(`Objective not found: ${input.ref}.`);
  }
  const tz = access.org.timezone;
  const opts = { timezone: tz, today: todayIn(tz, nowOf(ctx)), staleDays: access.org.staleDays };
  const cards = (await linkedCards(ctx.db, tz, [o.id])).get(o.id) ?? [];
  const events = await ctx.db
    .select()
    .from(objectiveEvent)
    .where(eq(objectiveEvent.objectiveId, o.id))
    .orderBy(desc(objectiveEvent.createdAt), desc(objectiveEvent.id));
  const person = await personLookup(ctx.db, [
    o.ownerId,
    o.closedById,
    ...cards.map((l) => l.card.ownerId),
    ...events.map((e) => e.actorId),
  ]);
  return {
    project: toProjectRef(p),
    timezone: tz,
    today: opts.today,
    objective: toItem(o, p.slug, cards, person, opts),
    cards: sortLinked(cards).map((l) => toObjectiveCard(l, p.slug, person)),
    events: events.map((e) => ({
      id: e.id,
      type: e.type,
      actor: person(e.actorId),
      client: e.client,
      data: (e.data as Record<string, unknown> | null) ?? null,
      created_at: e.createdAt.toISOString(),
    })),
  };
}

/**
 * Whether the project has or had any objective (the card page shows its objective line only then)
 * and whether one is active (only then does it offer the "link to an objective" agent phrase).
 */
export async function projectObjectiveFlags(db: Db, projectId: string): Promise<{ any: boolean; active: boolean }> {
  const rows = await db
    .selectDistinct({ status: objective.status })
    .from(objective)
    .where(eq(objective.projectId, projectId));
  return { any: rows.length > 0, active: rows.some((r) => r.status === "active") };
}

/** The objective a card points to, as the card page shows it; null without one. */
export async function cardObjectiveItem(
  ctx: Ctx,
  access: Access,
  c: Card,
  p: Project,
  person: (id: string) => Person,
): Promise<ObjectiveItem | null> {
  if (!c.objectiveId) return null;
  const [o] = await ctx.db.select().from(objective).where(eq(objective.id, c.objectiveId));
  if (!o) return null;
  const tz = access.org.timezone;
  const linked = (await linkedCards(ctx.db, tz, [o.id])).get(o.id) ?? [];
  const extra = await peopleById(ctx.db, [o.ownerId, o.closedById]);
  const opts = { timezone: tz, today: todayIn(tz, nowOf(ctx)), staleDays: access.org.staleDays };
  return toItem(o, p.slug, linked, (id) => extra.get(id) ?? person(id), opts);
}

/** For the project page filter: the objective named by ref ("SOLAR-O1" or "O1") of the project, or `not_found`. */
export async function requireProjectObjective(db: Db, p: Pick<Project, "id" | "slug">, value: string): Promise<Objective> {
  const typed = value.trim();
  const parsed = parseObjectiveRef(/^[Oo]\d+$/.test(typed) ? `${p.slug}-${typed}` : typed);
  if (parsed && parsed.slug.toLowerCase() === p.slug.toLowerCase()) {
    const [row] = await db
      .select()
      .from(objective)
      .where(and(eq(objective.projectId, p.id), eq(objective.number, parsed.number)));
    if (row) return row;
  }
  throw notFound(`Objective not found: ${value}.`);
}
