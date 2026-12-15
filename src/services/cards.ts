/** Card services: create (with quick record), read, search, status changes and field edits. */
import { and, count, desc, eq, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/types";
import { card, cardEvent, cardFollow, project, subtask } from "@/db/schema";
import type { Card, CardEventType } from "@/db/schema";
import {
  GET_CARD_EVENTS,
  SEARCH_LIMIT_MAX,
  type CardOutput,
  type CreateCardInput,
  type GetCardOutput,
  type SearchCardsInput,
  type SearchCardsOutput,
  type SetStatusInput,
  type UpdateCardInput,
} from "@/contracts";
import { authorize, can, decide } from "@/domain/can";
import { forbidden, invalidValue, notFound } from "@/domain/errors";
import { isIsoDay } from "@/domain/size";
import { planCreate, planStatusChange, validateTitle, type Status } from "@/domain/status";
import {
  type Access,
  type Ctx,
  cardReadableSql,
  type CardPeople,
  findCardByRef,
  findProject,
  findUserByDisplayName,
  findUserByHandle,
  normalizePersonName,
  personNotFound,
  handlesById,
  isProjectMember,
  loadAccess,
  nowOf,
  projectPeople,
  refOf,
  responsibleSql,
  resourceFor,
  validPeopleSentence,
} from "./context";
import { appendEvent, eventAtSql, resolveHappenedOn, toEventOutputs } from "./events";
import { visiblePeople } from "./person-day";
import { activeWorkstreams, requireWorkstream, workstreamForCard, workstreamsById } from "./workstreams";
import { objectiveRef } from "@/domain/objective";
import { activeObjectiveChoices, objectiveForCard, objectivesById } from "./objectives";
import { getCardCitations } from "./card-mentions";

// ---------------------------------------------------------------- output

export function toCardOutput(
  row: Card,
  projectSlug: string,
  handles: Map<string, string>,
  workstreamSlug: string | null,
  objectiveNumber: number | null = null,
): CardOutput {
  const handle = (id: string) => handles.get(id) ?? id;
  return {
    ref: refOf(projectSlug, row.number),
    project: projectSlug,
    workstream: workstreamSlug,
    objective: objectiveNumber === null ? null : objectiveRef(projectSlug, objectiveNumber),
    title: row.title,
    definition: row.definition,
    done_when: row.doneWhen,
    status: row.status,
    owner: row.ownerId ? handle(row.ownerId) : null,
    co_owners: row.coOwnerIds.map(handle),
    requester: handle(row.requesterId),
    created_by: handle(row.createdById),
    created_via: row.createdVia,
    waiting_for: row.waitingFor,
    recheck_on: row.recheckOn,
    evidence: row.evidence,
    size: row.size,
    due_on: row.dueOn,
    start_on: row.startOn,
    priority: row.priority,
    started_at: row.startedAt?.toISOString() ?? null,
    done_at: row.doneAt?.toISOString() ?? null,
    discarded_at: row.discardedAt?.toISOString() ?? null,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

async function cardOutput(db: Db, cardId: string, projectSlug: string): Promise<CardOutput> {
  const [row] = await db.select().from(card).where(eq(card.id, cardId));
  const handles = await handlesById(db, [row.ownerId, ...row.coOwnerIds, row.requesterId, row.createdById]);
  const workstreams = await workstreamsById(db, [row.workstreamId]);
  const objectives = await objectivesById(db, [row.objectiveId]);
  return toCardOutput(row, projectSlug, handles, workstreamOf(row, workstreams), objectiveNumberOf(row, objectives));
}

const objectiveNumberOf = (row: Card, byId: Map<string, { number: number }>) =>
  row.objectiveId ? (byId.get(row.objectiveId)?.number ?? null) : null;

const workstreamOf = (row: Card, byId: Map<string, { slug: string }>) =>
  row.workstreamId ? (byId.get(row.workstreamId)?.slug ?? null) : null;

// ---------------------------------------------------------------- follows

/**
 * Keeps automatic follows equal to {creator, owner, co-owners, requester}. Manual follows are untouched.
 */
async function syncAutoFollows(db: Db, ctx: Ctx, row: Card): Promise<void> {
  const people = [
    ...new Set(
      [row.createdById, row.ownerId, ...row.coOwnerIds, row.requesterId].filter((id): id is string => !!id),
    ),
  ];
  await db
    .delete(cardFollow)
    .where(
      and(
        eq(cardFollow.cardId, row.id),
        eq(cardFollow.reason, "auto"),
        notInArray(cardFollow.userId, people),
      ),
    );
  await db
    .insert(cardFollow)
    .values(
      people.map((userId) => ({
        organizationId: ctx.actor.organizationId,
        cardId: row.id,
        userId,
        reason: "auto" as const,
        createdAt: nowOf(ctx),
      })),
    )
    .onConflictDoNothing();
}

// ---------------------------------------------------------------- helpers

/**
 * Person named in `field` of a card operation on the project, by handle or else by a display name
 * only one person has, or `invalid_value` listing the people of that project. Call it only after
 * the actor was authorized on the project.
 */
async function resolveHandle(
  ctx: Ctx,
  handle: string,
  field: string,
  projectId: string,
  target?: CardPeople,
): Promise<{ id: string; handle: string }> {
  const found = (await findUserByHandle(ctx, handle)) ?? (await findUserByDisplayName(ctx, handle));
  if (found) return found;
  const people = await projectPeople(ctx, projectId, target);
  throw invalidValue(`${await personNotFound(ctx, field, handle)} ${validPeopleSentence(people)}`);
}

const OWNER_NOT_MEMBER = "The card owner must be a member of the project.";
const CO_OWNER_NOT_MEMBER = "Each co-owner of the card must be a member of the project.";

/**
 * `forbidden` for an owner (or co-owner) who is not a member of the project: names the person and,
 * when the actor can see them, lists the project's members (the people the owner can be).
 */
async function ownerNotMember(
  ctx: Ctx,
  projectId: string,
  projectSlug: string,
  ownerHandle: string,
  rule = OWNER_NOT_MEMBER,
) {
  const members = await projectPeople(ctx, projectId);
  const list = members.length > 0 ? ` Members: ${members.map((p) => `${p.handle} (${p.displayName})`).join(", ")}.` : "";
  return forbidden(`${rule} @${ownerHandle} is not a member of ${projectSlug}.${list}`);
}

/**
 * Resolves `co_owners` handles: deduplicated, the owner left out (they already do the work), each
 * one a member of the project unless already a co-owner. Returns ids in the order given.
 */
async function resolveCoOwners(
  ctx: Ctx,
  handles: readonly string[],
  proj: { id: string; slug: string },
  ownerId: string | null,
  current?: CardPeople,
): Promise<{ id: string; handle: string }[]> {
  const out = new Map<string, { id: string; handle: string }>();
  for (const typed of handles) {
    const person = await resolveHandle(ctx, typed, "co_owners", proj.id, current);
    if (person.id === ownerId || out.has(person.id)) continue;
    const kept = current?.coOwnerIds.includes(person.id) ?? false;
    if (!kept && !(await isProjectMember(ctx.db, proj.id, person.id))) {
      throw await ownerNotMember(ctx, proj.id, proj.slug, person.handle, CO_OWNER_NOT_MEMBER);
    }
    out.set(person.id, person);
  }
  if (out.size > 0 && ownerId === null) {
    throw invalidValue("A card needs an owner to have co-owners.");
  }
  return [...out.values()];
}

/** Event type of a status change, most specific first. */
export function statusEventType(from: Status, to: Status): CardEventType {
  if (to === "done") return "done";
  if (to === "discarded") return "discarded";
  if (from === "done" || from === "discarded") return "reopened";
  if (to === "waiting") return "waiting_opened";
  if (from === "waiting") return "waiting_closed";
  return "status_changed";
}

// ---------------------------------------------------------------- create

/**
 * `create_card`. Numbers come from `project.card_seq`, incremented inside the transaction (the
 * row lock serializes concurrent creates). Creating in `done` is the quick record: a `created`
 * event followed by a `done` event.
 */
export async function createCard(ctx: Ctx, input: CreateCardInput): Promise<CardOutput> {
  const access = await loadAccess(ctx);
  const proj = await findProject(ctx, input.project);
  // Before resolving handles, so a project the actor cannot see always answers not_found.
  authorize(access.actor, "read", resourceFor(access, proj.id));
  const now = nowOf(ctx);
  const happened = resolveHappenedOn(input.on, access.org.timezone, now);

  const owner = input.owner ? await resolveHandle(ctx, input.owner, "owner", proj.id) : null;
  const ownerId = owner ? owner.id : ctx.actor.userId;
  const requesterId = input.requester
    ? (await resolveHandle(ctx, input.requester, "requester", proj.id)).id
    : ctx.actor.userId;
  const workstreamId = input.workstream
    ? (await workstreamForCard(ctx.db, proj.id, input.workstream)).id
    : null;
  // Checked before authorizing for an early answer; checked again under a lock inside the write.
  if (input.objective) await objectiveForCard(ctx.db, proj, input.objective);

  const ownerIsProjectMember = await isProjectMember(ctx.db, proj.id, ownerId);
  if (
    owner &&
    !ownerIsProjectMember &&
    can(access.actor, "create_card", { ...resourceFor(access, proj.id), ownerIsProjectMember: true })
  ) {
    throw await ownerNotMember(ctx, proj.id, proj.slug, owner.handle);
  }
  authorize(access.actor, "create_card", { ...resourceFor(access, proj.id), ownerIsProjectMember });
  const coOwnerIds = (await resolveCoOwners(ctx, input.co_owners ?? [], proj, ownerId)).map((p) => p.id);

  const values = planCreate(
    {
      project: proj.slug,
      title: input.title,
      ownerId,
      requesterId,
      status: input.status,
      definition: input.definition,
      doneWhen: input.done_when,
      waitingFor: input.waiting_for,
      recheckOn: input.recheck_on,
      evidence: input.evidence,
      size: input.size,
      dueOn: input.due_on,
    },
    {
      actorUserId: ctx.actor.userId,
      client: ctx.actor.client,
      now,
      timezone: access.org.timezone,
      at: happened.at,
    },
  );

  const cardId = await ctx.db.transaction(async (tx) => {
    const linked = input.objective ? await objectiveForCard(tx, proj, input.objective) : null;
    const [seq] = await tx
      .update(project)
      .set({ cardSeq: sql`${project.cardSeq} + 1` })
      .where(eq(project.id, proj.id))
      .returning({ cardSeq: project.cardSeq });

    const [row] = await tx
      .insert(card)
      .values({
        ...values,
        organizationId: ctx.actor.organizationId,
        projectId: proj.id,
        workstreamId,
        objectiveId: linked?.id ?? null,
        coOwnerIds,
        number: seq.cardSeq,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await syncAutoFollows(tx, ctx, row);
    await appendEvent(tx, ctx, {
      cardId: row.id,
      type: "created",
      data: linked ? { status: row.status, objective: objectiveRef(proj.slug, linked.number) } : { status: row.status },
      at: now,
      happenedOn: happened.day,
    });
    if (row.status === "done") {
      await appendEvent(tx, ctx, {
        cardId: row.id,
        type: "done",
        body: row.evidence,
        data: { from: null, to: "done", evidence: row.evidence, size: row.size },
        at: now,
        happenedOn: happened.day,
      });
    }
    return row.id;
  });

  return cardOutput(ctx.db, cardId, proj.slug);
}

// ---------------------------------------------------------------- read

/** `get_card`: card, subtasks by position, last 30 events newest first (by the day they happened). */
export async function getCard(ctx: Ctx, input: { ref: string }): Promise<GetCardOutput> {
  const access = await loadAccess(ctx);
  const found = await findCardByRef(ctx, input.ref);
  authorize(access.actor, "read", resourceFor(access, found.project.id, found.card));

  const subtasks = await ctx.db
    .select()
    .from(subtask)
    .where(eq(subtask.cardId, found.card.id))
    .orderBy(subtask.position, subtask.createdAt);
  const events = await ctx.db
    .select()
    .from(cardEvent)
    .where(eq(cardEvent.cardId, found.card.id))
    .orderBy(desc(eventAtSql(access.org.timezone)), desc(cardEvent.createdAt), desc(cardEvent.id))
    .limit(GET_CARD_EVENTS);

  const handles = await handlesById(ctx.db, [
    found.card.ownerId,
    ...found.card.coOwnerIds,
    found.card.requesterId,
    found.card.createdById,
    ...subtasks.map((s) => s.doneBy),
  ]);

  const workstreams = await workstreamsById(ctx.db, [found.card.workstreamId]);
  const objectives = await objectivesById(ctx.db, [found.card.objectiveId]);
  const linked = found.card.objectiveId ? (objectives.get(found.card.objectiveId) ?? null) : null;
  const objectiveOwner = linked ? await handlesById(ctx.db, [linked.ownerId]) : new Map<string, string>();
  return {
    card: toCardOutput(
      found.card,
      found.project.slug,
      handles,
      workstreamOf(found.card, workstreams),
      objectiveNumberOf(found.card, objectives),
    ),
    objective: linked
      ? {
          ref: objectiveRef(found.project.slug, linked.number),
          title: linked.title,
          measure: linked.measure,
          owner: objectiveOwner.get(linked.ownerId) ?? linked.ownerId,
          period_end: linked.periodEnd,
          status: linked.status,
          outcome: linked.outcome,
        }
      : null,
    subtasks: subtasks.map((s) => ({
      id: s.id,
      title: s.title,
      position: s.position,
      done_at: s.doneAt?.toISOString() ?? null,
      done_by: s.doneBy ? (handles.get(s.doneBy) ?? s.doneBy) : null,
    })),
    events: await toEventOutputs(
      ctx.db,
      events.map((event) => ({
        event,
        projectSlug: found.project.slug,
        number: found.card.number,
      })),
      access.org.timezone,
    ),
    citations: await getCardCitations(ctx, access, { card: found.card, projectSlug: found.project.slug }),
  };
}

export function likePattern(query: string): string {
  return `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** `search_cards`: up to 10 cards the actor can read, most recently updated first. */
export async function searchCards(
  ctx: Ctx,
  input: SearchCardsInput,
): Promise<SearchCardsOutput> {
  const access = await loadAccess(ctx);
  const limit = Math.min(input.limit ?? SEARCH_LIMIT_MAX, SEARCH_LIMIT_MAX);
  const conditions: SQL[] = [
    eq(card.organizationId, ctx.actor.organizationId),
    cardReadableSql(access),
  ];

  let projectId: string | null = null;
  let projectRow: { id: string; slug: string } | null = null;
  if (input.project) {
    const proj = await findProject(ctx, input.project);
    if (decide(access.actor, "read", resourceFor(access, proj.id)) === "no_access") {
      throw notFound(`Project not found: ${input.project}.`);
    }
    projectId = proj.id;
    projectRow = proj;
    conditions.push(eq(card.projectId, proj.id));
  }
  if (input.workstream) {
    if (!projectId) throw invalidValue("To filter by workstream, give the project.");
    const ws = await requireWorkstream(ctx.db, projectId, input.workstream);
    conditions.push(eq(card.workstreamId, ws.id));
  }
  if (input.owner) {
    conditions.push(responsibleSql(await resolveOwnerFilter(ctx, access, input.owner)));
  }
  if (input.status) conditions.push(eq(card.status, input.status));
  const query = input.query?.trim();
  if (query) {
    const pattern = likePattern(query);
    conditions.push(
      or(sql`${card.title} ilike ${pattern}`, sql`${card.definition} ilike ${pattern}`) as SQL,
    );
  }

  const where = and(...conditions);
  const rows = await ctx.db
    .select({ card, slug: project.slug })
    .from(card)
    .innerJoin(project, eq(card.projectId, project.id))
    .where(where)
    .orderBy(desc(card.updatedAt), desc(card.id))
    .limit(limit);
  const total =
    rows.length < limit
      ? rows.length
      : (await ctx.db.select({ n: count() }).from(card).where(where))[0].n;

  const handles = await handlesById(
    ctx.db,
    rows.flatMap((r) => [r.card.ownerId, ...r.card.coOwnerIds]),
  );
  const cards = rows.map(({ card: c, slug }) => ({
    ref: refOf(slug, c.number),
    title: c.title,
    status: c.status,
    owner: c.ownerId ? (handles.get(c.ownerId) ?? c.ownerId) : null,
    co_owners: c.coOwnerIds.map((id) => handles.get(id) ?? id),
    updated_at: c.updatedAt.toISOString(),
  }));
  return projectRow
    ? {
        cards,
        total,
        workstreams: await activeWorkstreams(ctx.db, projectRow.id),
        objectives: await activeObjectiveChoices(ctx.db, projectRow),
      }
    : { cards, total };
}

/**
 * User id behind `search_cards` owner: "me" is the actor; otherwise a person the actor can see
 * (the Time rule), or `invalid_value` listing those people.
 */
async function resolveOwnerFilter(ctx: Ctx, access: Access, handle: string): Promise<string> {
  const wanted = handle.replace(/^@/, "").toLowerCase();
  if (wanted === "me") return ctx.actor.userId;
  const people = await visiblePeople(ctx, access);
  const found = people.find((p) => p.handle.toLowerCase() === wanted);
  if (found) return found.id;
  const byName = people.filter((p) => normalizePersonName(p.displayName) === normalizePersonName(handle));
  if (byName.length === 1) return byName[0].id;
  throw invalidValue(`Person not found in owner: ${handle}. ${validPeopleSentence(people)}`);
}

// ---------------------------------------------------------------- status

/**
 * Runs a card mutation in a transaction holding the card's row lock, so authorization and
 * validation read the state they write over. `fn` gets a ctx bound to the transaction.
 */
async function withCardLock<T>(ctx: Ctx, ref: string, fn: (locked: Ctx) => Promise<T>): Promise<T> {
  return ctx.db.transaction(async (tx) => {
    const locked: Ctx = { ...ctx, db: tx };
    const found = await findCardByRef(locked, ref);
    await tx.select({ id: card.id }).from(card).where(eq(card.id, found.card.id)).for("update");
    return fn(locked);
  });
}

/** `set_status`: applies the domain status rules and appends one event. */
export async function setStatus(ctx: Ctx, input: SetStatusInput): Promise<CardOutput> {
  return withCardLock(ctx, input.ref, (locked) => setStatusLocked(locked, input));
}

async function setStatusLocked(ctx: Ctx, input: SetStatusInput): Promise<CardOutput> {
  const access = await loadAccess(ctx);
  const found = await findCardByRef(ctx, input.ref);
  authorize(access.actor, "change_status", resourceFor(access, found.project.id, found.card));
  const now = nowOf(ctx);
  const happened = resolveHappenedOn(input.on, access.org.timezone, now);
  const current = found.card;

  const plan = planStatusChange(
    current,
    input.status,
    {
      doneWhen: input.done_when,
      waitingFor: input.waiting_for,
      recheckOn: input.recheck_on,
      evidence: input.evidence,
      size: input.size,
      reason: input.reason,
    },
    { now, timezone: access.org.timezone, at: happened.at },
  );

  await ctx.db.transaction(async (tx) => {
    const [row] = await tx
      .update(card)
      .set({ ...plan.patch, updatedAt: now })
      .where(eq(card.id, current.id))
      .returning();

    const type = statusEventType(plan.from, plan.to);
    const data: Record<string, unknown> = { from: plan.from, to: plan.to };
    if (plan.to === "waiting") {
      data.waiting_for = row.waitingFor;
      data.recheck_on = row.recheckOn;
    }
    if (plan.from === "waiting" && plan.to !== "waiting") {
      data.waiting_for = current.waitingFor;
    }
    if (plan.to === "doing") data.done_when = row.doneWhen;
    if (plan.to === "done") {
      data.evidence = row.evidence;
      data.size = row.size;
    }
    if (plan.to === "discarded") data.reason = plan.reason;

    await appendEvent(tx, ctx, {
      cardId: current.id,
      type,
      body: plan.to === "discarded" ? plan.reason : plan.to === "done" ? row.evidence : null,
      data,
      at: now,
      happenedOn: happened.day,
    });
  });

  return cardOutput(ctx.db, current.id, found.project.slug);
}

// ---------------------------------------------------------------- update

type FieldChange = { field: string; before: unknown; after: unknown };

function clean(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function checkDay(value: string | null, field: string): string | null {
  if (value !== null && !isIsoDay(value)) {
    throw invalidValue(`Invalid ${field}: ${value}. Use the format YYYY-MM-DD.`);
  }
  return value;
}

/**
 * `update_card`: edits plain fields. One `field_changed` event per changed field, with
 * before/after (people as handles). Changing owner, co-owners or requester moves the automatic
 * follows. `co_owners` replaces the list; the owner is never a co-owner, so naming a co-owner as
 * the owner takes them off the list, and removing the owner (inbox only) clears it.
 */
export async function updateCard(ctx: Ctx, input: UpdateCardInput): Promise<CardOutput> {
  return withCardLock(ctx, input.ref, (locked) => updateCardLocked(locked, input));
}

async function updateCardLocked(ctx: Ctx, input: UpdateCardInput): Promise<CardOutput> {
  const access = await loadAccess(ctx);
  const found = await findCardByRef(ctx, input.ref);
  authorize(access.actor, "edit_fields", resourceFor(access, found.project.id, found.card));
  const now = nowOf(ctx);
  const current = found.card;

  const patch: Partial<Card> = {};
  const changes: FieldChange[] = [];
  const people = new Map<string, string>();
  /** Workstream id -> name, for the event's before/after. */
  const workstreamNames = new Map<string, string>();
  /** Objective id -> ref, for the event's before/after. */
  const objectiveRefs = new Map<string, string>();

  const track = <K extends keyof Card>(column: K, field: string, after: Card[K]) => {
    if (current[column] === after) return;
    patch[column] = after;
    changes.push({ field, before: current[column], after });
  };

  if (input.title !== undefined) track("title", "title", validateTitle(input.title));
  if (input.workstream !== undefined) {
    let workstreamId: string | null = null;
    if (input.workstream !== null) {
      const ws = await workstreamForCard(ctx.db, found.project.id, input.workstream);
      workstreamId = ws.id;
      workstreamNames.set(ws.id, ws.name);
    }
    track("workstreamId", "workstream", workstreamId);
  }
  if (input.objective !== undefined) {
    let objectiveId: string | null = null;
    if (input.objective !== null) {
      // ctx.db is the card lock's transaction: the objective row stays share-locked until commit.
      const o = await objectiveForCard(ctx.db, found.project, input.objective);
      objectiveId = o.id;
      objectiveRefs.set(o.id, objectiveRef(found.project.slug, o.number));
    }
    track("objectiveId", "objective", objectiveId);
  }
  if (input.definition !== undefined) track("definition", "definition", clean(input.definition));
  if (input.done_when !== undefined) {
    const doneWhen = clean(input.done_when);
    if (doneWhen === null) throw invalidValue("done_when cannot be empty.");
    track("doneWhen", "done_when", doneWhen);
  }
  if (input.owner !== undefined) {
    let ownerId: string | null = null;
    if (input.owner === null) {
      if (current.status !== "inbox") {
        throw invalidValue("A card can only have no owner in inbox.");
      }
    } else {
      const owner = await resolveHandle(ctx, input.owner, "owner", found.project.id, current);
      ownerId = owner.id;
      people.set(owner.id, owner.handle);
      if (ownerId !== current.ownerId && !(await isProjectMember(ctx.db, found.project.id, ownerId))) {
        throw await ownerNotMember(ctx, found.project.id, found.project.slug, owner.handle);
      }
    }
    track("ownerId", "owner", ownerId);
  }
  {
    const ownerAfter = "ownerId" in patch ? (patch.ownerId ?? null) : current.ownerId;
    let coOwners: string[] = current.coOwnerIds;
    if (input.co_owners !== undefined) {
      const resolved = await resolveCoOwners(ctx, input.co_owners, found.project, ownerAfter, current);
      for (const p of resolved) people.set(p.id, p.handle);
      coOwners = resolved.map((p) => p.id);
    }
    coOwners = ownerAfter === null ? [] : coOwners.filter((id) => id !== ownerAfter);
    const same =
      coOwners.length === current.coOwnerIds.length &&
      coOwners.every((id) => current.coOwnerIds.includes(id));
    if (!same) {
      patch.coOwnerIds = coOwners;
      changes.push({ field: "co_owners", before: current.coOwnerIds, after: coOwners });
    }
  }
  if (input.requester !== undefined) {
    const requester = await resolveHandle(ctx, input.requester, "requester", found.project.id, current);
    people.set(requester.id, requester.handle);
    track("requesterId", "requester", requester.id);
  }
  if (input.due_on !== undefined) track("dueOn", "due_on", checkDay(input.due_on, "due_on"));
  if (input.start_on !== undefined) {
    track("startOn", "start_on", checkDay(input.start_on, "start_on"));
  }
  if (input.priority !== undefined) track("priority", "priority", input.priority);

  if (changes.length > 0) {
    const handles = await handlesById(ctx.db, [current.ownerId, ...current.coOwnerIds, current.requesterId]);
    for (const [id, handle] of people) handles.set(id, handle);
    for (const [id, ws] of await workstreamsById(ctx.db, [current.workstreamId])) {
      workstreamNames.set(id, ws.name);
    }
    for (const [id, o] of await objectivesById(ctx.db, [current.objectiveId])) {
      objectiveRefs.set(id, objectiveRef(found.project.slug, o.number));
    }
    // Events store people as handles, workstreams as names and objectives as refs, never ids.
    const asHandle = (field: string, value: unknown) => {
      if (field === "co_owners" && Array.isArray(value)) {
        return value.map((id: string) => handles.get(id) ?? id);
      }
      if (typeof value !== "string") return value;
      if (field === "owner" || field === "requester") return handles.get(value) ?? value;
      if (field === "workstream") return workstreamNames.get(value) ?? value;
      if (field === "objective") return objectiveRefs.get(value) ?? value;
      return value;
    };

    await ctx.db.transaction(async (tx) => {
      const [row] = await tx
        .update(card)
        .set({ ...patch, updatedAt: now })
        .where(eq(card.id, current.id))
        .returning();
      for (const change of changes) {
        await appendEvent(tx, ctx, {
          cardId: current.id,
          type: "field_changed",
          data: {
            field: change.field,
            before: asHandle(change.field, change.before) ?? null,
            after: asHandle(change.field, change.after) ?? null,
          },
          at: now,
        });
      }
      if ("ownerId" in patch || "coOwnerIds" in patch || "requesterId" in patch) {
        await syncAutoFollows(tx, ctx, row);
      }
    });
  }

  return cardOutput(ctx.db, current.id, found.project.slug);
}
