/**
 * Card events. Every write goes through `appendEvent`, which records the actor and client and
 * moves `card.updated_at`.
 */
import { type AnyColumn, desc, eq, Param, sql } from "drizzle-orm";
import type { Db } from "@/db/types";
import { card, cardEvent, organization } from "@/db/schema";
import type { CardEvent, CardEventType } from "@/db/schema";
import type { EventOutput, LogUpdateInput } from "@/contracts";
import { authorize } from "@/domain/can";
import { invalidValue } from "@/domain/errors";
import { addDays, dayIn, isIsoDay, todayIn } from "@/domain/size";
import {
  type Ctx,
  dayStart,
  findCardByRef,
  handlesById,
  loadAccess,
  nowOf,
  refOf,
  resourceFor,
} from "./context";
import { insertMentions, resolveMentions } from "./mentions";

export type AppendEventInput = {
  cardId: string;
  type: CardEventType;
  body?: string | null;
  link?: string | null;
  data?: Record<string, unknown> | null;
  /** Defaults to the ctx clock. */
  at?: Date;
  /** Day the work happened (`YYYY-MM-DD`, org timezone). Defaults to the day of `at`. */
  happenedOn?: string;
};

// ---------------------------------------------------------------- happened on

/**
 * The day an event happened and the instant it stands for. Without `on`, or with `on` today, it
 * is the recording instant. A past `on` stands for the last instant of that day in the
 * organization's timezone (23:59:59.999): `done_at`, `started_at` and `discarded_at` take it, and
 * the event sorts after everything recorded live that day.
 */
export type HappenedOn = { day: string; at: Date };

/** Resolves an optional `on` against the clock. Throws `invalid_value` for a bad or future day. */
export function resolveHappenedOn(on: string | undefined, timezone: string, now: Date): HappenedOn {
  const today = todayIn(timezone, now);
  if (on === undefined || on === today) return { day: today, at: now };
  if (!isIsoDay(on)) throw invalidValue(`Invalid on: ${on}. Use the format YYYY-MM-DD.`);
  if (on > today) throw invalidValue(`on cannot be in the future (today is ${today}).`);
  return { day: on, at: endOfDay(on, timezone) };
}

/** Last instant (millisecond) of a calendar day in a timezone. */
export function endOfDay(day: string, timezone: string): Date {
  return new Date(dayStart(addDays(day, 1), timezone).getTime() - 1);
}

/** The day an event happened; rows from before the column fall back to the day of `created_at`. */
export function eventDay(event: Pick<CardEvent, "happenedOn" | "createdAt">, timezone: string): string {
  return event.happenedOn ?? dayIn(timezone, event.createdAt);
}

/**
 * SQL instant of an event on the day it happened (the SQL form of `resolveHappenedOn`'s `at`):
 * `created_at` when recorded that same day (or when `happened_on` is null), else the last instant
 * of `happened_on`. Every read that buckets, orders or ages events by day uses it.
 */
export function eventAtSql(
  timezone: string,
  table: { createdAt: AnyColumn; happenedOn: AnyColumn } = cardEvent,
) {
  return sql<Date>`least(${table.createdAt}, ((${table.happenedOn} + 1)::timestamp at time zone ${timezone}) - interval '1 millisecond')`.mapWith(
    cardEvent.createdAt,
  );
}

/**
 * An instant to compare with `eventAtSql` (`gte(eventAt, atParam(start))`). The SQL expression has
 * no encoder, so a bare Date reaches the driver as is: PGlite accepts it, postgres-js throws.
 */
export function atParam(value: Date) {
  return new Param(value, cardEvent.createdAt);
}

/** Latest event instant of the outer query's card (null without events). */
export function lastEventAtSql(timezone: string) {
  const at = eventAtSql(timezone);
  return sql<Date | null>`(select max(${at}) from ${cardEvent} where ${cardEvent.cardId} = ${card.id})`.mapWith(
    cardEvent.createdAt,
  );
}

/** The single place that writes `card_event`. Pass the transaction as `db` inside one. */
export async function appendEvent(
  db: Db,
  ctx: Ctx,
  input: AppendEventInput,
): Promise<CardEvent> {
  // Keep each card's timeline strictly ordered, even when several events share one instant.
  const [last] = await db
    .select({ createdAt: cardEvent.createdAt })
    .from(cardEvent)
    .where(eq(cardEvent.cardId, input.cardId))
    .orderBy(desc(cardEvent.createdAt))
    .limit(1);
  let at = input.at ?? nowOf(ctx);
  if (last && at.getTime() <= last.createdAt.getTime()) {
    at = new Date(last.createdAt.getTime() + 1);
  }
  const [row] = await db
    .insert(cardEvent)
    .values({
      organizationId: ctx.actor.organizationId,
      cardId: input.cardId,
      actorId: ctx.actor.userId,
      client: ctx.actor.client,
      type: input.type,
      body: input.body ?? null,
      link: input.link ?? null,
      data: input.data ?? null,
      happenedOn:
        input.happenedOn ??
        sql`(${at.toISOString()}::timestamptz at time zone (select ${organization.timezone} from ${organization} where ${organization.id} = ${ctx.actor.organizationId}))::date`,
      createdAt: at,
    })
    .returning();
  await db.update(card).set({ updatedAt: at }).where(eq(card.id, input.cardId));
  return row;
}

export function toEventOutput(
  event: CardEvent,
  ref: string,
  handles: Map<string, string>,
  timezone: string,
): EventOutput {
  return {
    id: event.id,
    ref,
    type: event.type,
    actor: handles.get(event.actorId) ?? event.actorId,
    client: event.client,
    body: event.body,
    link: event.link,
    data: (event.data as Record<string, unknown> | null) ?? null,
    reverts_event_id: event.revertsEventId,
    reverted_at: event.revertedAt?.toISOString() ?? null,
    happened_on: eventDay(event, timezone),
    created_at: event.createdAt.toISOString(),
  };
}

/** Maps rows that carry their card's project slug and number. */
export async function toEventOutputs(
  db: Db,
  rows: { event: CardEvent; projectSlug: string; number: number }[],
  timezone: string,
): Promise<EventOutput[]> {
  const handles = await handlesById(
    db,
    rows.map((r) => r.event.actorId),
  );
  return rows.map((r) => toEventOutput(r.event, refOf(r.projectSlug, r.number), handles, timezone));
}

/**
 * `log_update`: appends an `update` event, on a past day when `on` is given. Members and above.
 * `@handle` in the text mentions a person who can read the card (`invalid_value` otherwise).
 */
export async function logUpdate(ctx: Ctx, input: LogUpdateInput): Promise<EventOutput> {
  const access = await loadAccess(ctx);
  const found = await findCardByRef(ctx, input.ref);
  authorize(access.actor, "log_update", resourceFor(access, found.project.id, found.card));
  const tz = access.org.timezone;
  const happened = resolveHappenedOn(input.on, tz, nowOf(ctx));
  const text = input.text.trim();
  const mentioned = await resolveMentions(ctx, text, found);

  const event = await ctx.db.transaction(async (tx) => {
    const row = await appendEvent(tx, ctx, {
      cardId: found.card.id,
      type: "update",
      body: text,
      link: input.link ?? null,
      happenedOn: happened.day,
    });
    await insertMentions(tx, ctx, row.id, mentioned);
    return row;
  });
  const handles = await handlesById(ctx.db, [event.actorId]);
  return toEventOutput(event, refOf(found.project.slug, found.card.number), handles, tz);
}
