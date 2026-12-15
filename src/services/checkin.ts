/**
 * Check-in and check-out (spec "MCP surface"). Days are calendar days in the organization
 * timezone; the actor's previous check-in is the cursor for "since my last check-in".
 */
import { and, asc, desc, eq, gt, gte, inArray, lt, ne, sql, type SQL } from "drizzle-orm";
import { card, cardEvent, cardFollow, checkIn as checkInTable, project, user } from "@/db/schema";
import type { Card, CardEvent, Project } from "@/db/schema";
import type { CheckInOutput, CheckOutInput, CheckOutOutput } from "@/contracts";
import { invalidValue } from "@/domain/errors";
import { OPEN_STATUSES } from "@/domain/open-card";
import { addDays, dayIn, isIsoDay, todayIn } from "@/domain/size";
import { getAttention, staleDoingCards, waitingDueCards } from "./attention";
import {
  type Ctx,
  cardReadableSql,
  responsibleSql,
  dayStart,
  handlesById,
  loadAccess,
  nowOf,
  refOf,
} from "./context";
import { atParam, eventAtSql, toEventOutputs } from "./events";
import { mentionEvents } from "./mentions";
import { objectiveRef } from "@/domain/objective";
import { objectivesById, objectivesClosing } from "./objectives";

const header = (c: Card, p: Project) => ({
  ref: refOf(p.slug, c.number),
  project: p.slug,
  title: c.title,
  status: c.status,
});

type EventRow = { event: CardEvent; card: Card; project: Project };

/** Groups event rows by card, keeping the order in which cards first appear. */
function groupByCard(rows: EventRow[]): { card: Card; project: Project; events: CardEvent[] }[] {
  const groups = new Map<string, { card: Card; project: Project; events: CardEvent[] }>();
  for (const row of rows) {
    let group = groups.get(row.card.id);
    if (!group) {
      group = { card: row.card, project: row.project, events: [] };
      groups.set(row.card.id, group);
    }
    group.events.push(row.event);
  }
  return [...groups.values()];
}

async function eventOutputs(
  ctx: Ctx,
  group: { card: Card; project: Project; events: CardEvent[] },
  timezone: string,
) {
  return toEventOutputs(
    ctx.db,
    group.events.map((event) => ({
      event,
      projectSlug: group.project.slug,
      number: group.card.number,
    })),
    timezone,
  );
}

// ---------------------------------------------------------------- check-in

/** `check_in`: sections 1-7 in the spec's order, then `attention_count` and `pending`, then records a `check_in` row of kind `in`. */
export async function checkIn(ctx: Ctx): Promise<CheckInOutput> {
  const access = await loadAccess(ctx);
  const { db } = ctx;
  const me = ctx.actor.userId;
  const orgId = ctx.actor.organizationId;
  const tz = access.org.timezone;
  const now = nowOf(ctx);
  const today = todayIn(tz, now);

  const [previous] = await db
    .select({ createdAt: checkInTable.createdAt })
    .from(checkInTable)
    .where(
      and(
        eq(checkInTable.organizationId, orgId),
        eq(checkInTable.userId, me),
        eq(checkInTable.kind, "in"),
      ),
    )
    .orderBy(desc(checkInTable.createdAt))
    .limit(1);
  const since = previous?.createdAt ?? null;

  const mineBase = and(eq(card.organizationId, orgId), responsibleSql(me));

  // 1. new_requests: cards I own or co-own, created by someone else since my last check-in.
  const newRequestRows = await db
    .select({ card, project })
    .from(card)
    .innerJoin(project, eq(card.projectId, project.id))
    .where(
      and(
        mineBase,
        ne(card.createdById, me),
        since ? gt(card.createdAt, since) : inArray(card.status, [...OPEN_STATUSES]),
      ),
    )
    .orderBy(asc(card.createdAt), asc(card.number));

  // 2. mentions: updates by others that mention me, since my last check-in.
  const mentionRows = await mentionEvents(
    ctx,
    and(
      eq(cardEvent.organizationId, orgId),
      cardReadableSql(access),
      since ? gt(cardEvent.createdAt, since) : undefined,
    ) as SQL,
    me,
  );
  const mentionedIds = new Set(mentionRows.map((r) => r.event.id));

  // 3. followed_updates: events by others on cards I follow, since my last check-in, minus mentions.
  const followedConditions: SQL[] = [
    eq(cardEvent.organizationId, orgId),
    ne(cardEvent.actorId, me),
    cardReadableSql(access),
  ];
  if (since) followedConditions.push(gt(cardEvent.createdAt, since));
  const followedRows = (
    await db
      .select({ event: cardEvent, card, project })
      .from(cardEvent)
      .innerJoin(
        cardFollow,
        and(eq(cardFollow.cardId, cardEvent.cardId), eq(cardFollow.userId, me)),
      )
      .innerJoin(card, eq(cardEvent.cardId, card.id))
      .innerJoin(project, eq(card.projectId, project.id))
      .where(and(...followedConditions))
      .orderBy(desc(cardEvent.createdAt), desc(cardEvent.id))
  )
    .reverse()
    .filter((r) => !mentionedIds.has(r.event.id));

  // 4. mine: doing, then todo.
  const mineRows = await db
    .select({ card, project })
    .from(card)
    .innerJoin(project, eq(card.projectId, project.id))
    .where(and(mineBase, inArray(card.status, ["doing", "todo"])))
    .orderBy(
      sql`case when ${card.status} = 'doing' then 0 else 1 end`,
      desc(card.updatedAt),
    );

  // 5. waiting_due: my waiting cards with recheck_on <= today.
  const waitingRows = await waitingDueCards(ctx, mineBase as SQL, today);

  // 6. stale: my doing cards with no event for stale_days business days.
  const stale = await staleDoingCards(ctx, mineBase as SQL, {
    today,
    timezone: tz,
    staleDays: access.org.staleDays,
  });

  // 7. yesterday_open: the last day (before today) on which my events happened has no check-out.
  const eventAt = eventAtSql(tz);
  const [lastMine] = await db
    .select({ at: eventAt })
    .from(cardEvent)
    .where(
      and(
        eq(cardEvent.organizationId, orgId),
        eq(cardEvent.actorId, me),
        lt(eventAt, atParam(dayStart(today, tz))),
      ),
    )
    .orderBy(desc(eventAt))
    .limit(1);
  let yesterdayOpen = false;
  if (lastMine) {
    const [out] = await db
      .select({ id: checkInTable.id })
      .from(checkInTable)
      .where(
        and(
          eq(checkInTable.organizationId, orgId),
          eq(checkInTable.userId, me),
          eq(checkInTable.kind, "out"),
          eq(checkInTable.day, dayIn(tz, lastMine.at)),
        ),
      )
      .limit(1);
    yesterdayOpen = !out;
  }

  const handles = await handlesById(
    db,
    newRequestRows.flatMap((r) => [r.card.createdById, r.card.requesterId]),
  );
  const [self] = await db
    .select({ handle: user.handle, displayName: user.displayName })
    .from(user)
    .where(eq(user.id, me));
  const handle = (id: string) => handles.get(id) ?? id;

  // 9-10. attention_count and pending: the Meu dia queue; pending is what the lists above do not show.
  const attention = await getAttention(ctx);
  const newRequestRefs = new Set([...newRequestRows.map((r) => refOf(r.project.slug, r.card.number))]);
  const mentionedRefs = new Set(mentionRows.map((r) => refOf(r.project.slug, r.card.number)));
  const pending: CheckInOutput["pending"] = [];
  for (const item of attention.items) {
    const base = { ref: item.ref, project: item.project.slug, title: item.title, status: item.status };
    if (item.kind === "request" && !newRequestRefs.has(item.ref)) {
      pending.push({ ...base, kind: "request", from: item.from.handle });
    } else if (item.kind === "mention" && !mentionedRefs.has(item.ref)) {
      pending.push({
        ...base,
        kind: "mention",
        from: item.from.handle,
        text: item.text,
        mentioned_at: item.mentioned_at,
      });
    }
  }

  const byCard = async (rows: EventRow[]) => {
    const out = [];
    for (const group of groupByCard(rows)) {
      out.push({ ...header(group.card, group.project), events: await eventOutputs(ctx, group, tz) });
    }
    return out;
  };
  const mineObjectives = await objectivesById(db, mineRows.map((r) => r.card.objectiveId));
  const closing = await objectivesClosing(ctx, access, today);
  const mentions = await byCard(mentionRows);
  const followedUpdates = await byCard(followedRows);

  await db.insert(checkInTable).values({
    organizationId: orgId,
    userId: me,
    kind: "in",
    day: today,
    createdAt: now,
  });

  return {
    day: today,
    since: since?.toISOString() ?? null,
    me: { handle: self.handle, display_name: self.displayName },
    new_requests: newRequestRows.map(({ card: c, project: p }) => ({
      ...header(c, p),
      created_by: handle(c.createdById),
      requester: handle(c.requesterId),
      created_at: c.createdAt.toISOString(),
    })),
    mentions,
    followed_updates: followedUpdates,
    mine: mineRows.map(({ card: c, project: p }) => ({
      ...header(c, p),
      objective: c.objectiveId && mineObjectives.has(c.objectiveId)
        ? objectiveRef(p.slug, mineObjectives.get(c.objectiveId)!.number)
        : null,
      done_when: c.doneWhen,
      due_on: c.dueOn,
      updated_at: c.updatedAt.toISOString(),
    })),
    waiting_due: waitingRows.map(({ card: c, project: p }) => ({
      ...header(c, p),
      waiting_for: c.waitingFor ?? "",
      recheck_on: c.recheckOn as string,
    })),
    stale: stale.map(({ card: c, project: p, last, idle }) => ({
      ...header(c, p),
      last_event_at: last.toISOString(),
      idle_business_days: idle,
    })),
    yesterday_open: yesterdayOpen,
    attention_count: attention.items.length,
    pending,
    objectives_closing: closing,
  };
}

// ---------------------------------------------------------------- check-out

/**
 * `check_out`: my events that happened that day (told late or live) grouped by project and card, counts by size of the cards I
 * moved to done that day, my doing cards with no event that day. Records a `check_in` of kind `out`.
 */
export async function checkOut(ctx: Ctx, input: CheckOutInput = {}): Promise<CheckOutOutput> {
  const access = await loadAccess(ctx);
  const { db } = ctx;
  const me = ctx.actor.userId;
  const orgId = ctx.actor.organizationId;
  const tz = access.org.timezone;
  const now = nowOf(ctx);
  const day = input.day ?? todayIn(tz, now);
  if (!isIsoDay(day)) throw invalidValue(`Invalid day: ${day}. Use the format YYYY-MM-DD.`);
  const start = dayStart(day, tz);
  const end = dayStart(addDays(day, 1), tz);
  const eventAt = eventAtSql(tz);

  const rows = await db
    .select({ event: cardEvent, card, project })
    .from(cardEvent)
    .innerJoin(card, eq(cardEvent.cardId, card.id))
    .innerJoin(project, eq(card.projectId, project.id))
    .where(
      and(
        eq(cardEvent.organizationId, orgId),
        eq(cardEvent.actorId, me),
        gte(eventAt, atParam(start)),
        lt(eventAt, atParam(end)),
      ),
    )
    .orderBy(asc(eventAt), asc(cardEvent.createdAt), asc(cardEvent.id));

  // Group by project, then card, in order of first appearance.
  const rowsByProject = new Map<string, EventRow[]>();
  for (const row of rows) {
    const list = rowsByProject.get(row.project.slug) ?? [];
    list.push(row);
    rowsByProject.set(row.project.slug, list);
  }
  const projects: CheckOutOutput["projects"] = [];
  for (const [slug, projectRows] of rowsByProject) {
    const cards = [];
    for (const group of groupByCard(projectRows)) {
      cards.push({ ...header(group.card, group.project), events: await eventOutputs(ctx, group, tz) });
    }
    projects.push({ project: slug, cards });
  }

  const doneBySize = { small: 0, medium: 0, large: 0 };
  const countedDone = new Set<string>();
  for (const { event, card: c } of rows) {
    if (event.type !== "done" || countedDone.has(c.id)) continue;
    countedDone.add(c.id);
    const data = (event.data ?? {}) as { size?: unknown };
    const size = typeof data.size === "string" ? data.size : c.size;
    if (size === "small" || size === "medium" || size === "large") doneBySize[size] += 1;
  }

  const idleRows = await db
    .select({ card, project })
    .from(card)
    .innerJoin(project, eq(card.projectId, project.id))
    .where(
      and(
        eq(card.organizationId, orgId),
        responsibleSql(me),
        eq(card.status, "doing"),
        sql`not exists (select 1 from ${cardEvent} where ${cardEvent.cardId} = ${card.id} and ${eventAt} >= ${start.toISOString()} and ${eventAt} < ${end.toISOString()})`,
      ),
    )
    .orderBy(desc(card.updatedAt));
  const handles = await handlesById(db, idleRows.flatMap((r) => [r.card.ownerId, ...r.card.coOwnerIds]));

  await db.insert(checkInTable).values({
    organizationId: orgId,
    userId: me,
    kind: "out",
    day,
    createdAt: now,
  });

  return {
    day,
    projects,
    done_by_size: doneBySize,
    doing_without_event_today: idleRows.map(({ card: c, project: p }) => ({
      ref: refOf(p.slug, c.number),
      title: c.title,
      status: c.status,
      owner: c.ownerId ? (handles.get(c.ownerId) ?? c.ownerId) : null,
      co_owners: c.coOwnerIds.map((id) => handles.get(id) ?? id),
      updated_at: c.updatedAt.toISOString(),
    })),
  };
}
