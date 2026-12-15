/**
 * Attention queue ("Pede atenção" on /feed) and the card queries it shares with `check_in`.
 * Both scope overdue waits and stale cards to the actor's own cards; requests and mentions are the
 * ones addressed to the actor. `getAttention` is read-only: it never records a check-in.
 */
import { and, asc, eq, inArray, lte, ne, sql, type SQL } from "drizzle-orm";
import { card, cardEvent, project } from "@/db/schema";
import type { Card, Project } from "@/db/schema";
import type { AttentionItem, AttentionResponse } from "@/contracts";
import { calendarDaysBetween, idleBusinessDays } from "@/domain/open-card";
import { isResponsible } from "@/domain/can";
import { todayIn } from "@/domain/size";
import {
  type Ctx,
  cardReadableSql,
  responsibleSql,
  loadAccess,
  nowOf,
  peopleById,
  refOf,
  toProjectRef,
} from "./context";
import { lastEventAtSql } from "./events";
import { unansweredMentions } from "./mentions";

type CardRow = { card: Card; project: Project };

/** Waiting cards whose `recheck_on` is `today` or earlier (the SQL form of `overdueDays`). */
export function overdueWaitSql(today: string): SQL {
  return and(eq(card.status, "waiting"), lte(card.recheckOn, today)) as SQL;
}

/** Waiting cards matching `scope` whose `recheck_on` is `today` or earlier, oldest recheck first. */
export async function waitingDueCards(ctx: Ctx, scope: SQL, today: string): Promise<CardRow[]> {
  return ctx.db
    .select({ card, project })
    .from(card)
    .innerJoin(project, eq(card.projectId, project.id))
    .where(and(scope, overdueWaitSql(today)))
    .orderBy(asc(card.recheckOn), asc(card.number));
}

export type StaleRow = CardRow & { last: Date; idle: number };

/**
 * Doing cards matching `scope` with no event for `staleDays` business days (org timezone, by the day
 * each event happened), the longest idle first. A card without events falls back to its `updated_at`.
 */
export async function staleDoingCards(
  ctx: Ctx,
  scope: SQL,
  opts: { today: string; timezone: string; staleDays: number },
): Promise<StaleRow[]> {
  const lastEventAt = lastEventAtSql(opts.timezone);
  const rows = await ctx.db
    .select({ card, project, lastEventAt })
    .from(card)
    .innerJoin(project, eq(card.projectId, project.id))
    .where(and(scope, eq(card.status, "doing")));
  return rows
    .map((r) => {
      const last = r.lastEventAt ?? r.card.updatedAt;
      return {
        card: r.card,
        project: r.project,
        last,
        idle: idleBusinessDays(opts.timezone, last, opts.today),
      };
    })
    .filter((r) => r.idle >= opts.staleDays)
    .sort((a, b) => a.last.getTime() - b.last.getTime());
}

/**
 * Open cards someone asked of `userId` (owner or co-owner is them, requester is someone else) that are still
 * in inbox or todo and have no event written by them. Oldest first.
 */
export async function untouchedRequestsTo(ctx: Ctx, scope: SQL, userId: string): Promise<CardRow[]> {
  return ctx.db
    .select({ card, project })
    .from(card)
    .innerJoin(project, eq(card.projectId, project.id))
    .where(
      and(
        scope,
        responsibleSql(userId),
        ne(card.requesterId, userId),
        inArray(card.status, ["inbox", "todo"]),
        sql`not exists (select 1 from ${cardEvent} where ${cardEvent.cardId} = ${card.id} and ${cardEvent.actorId} = ${userId})`,
      ),
    )
    .orderBy(asc(card.createdAt), asc(card.number));
}

/**
 * The viewer's attention queue for today, in this order: overdue waits on the viewer's cards,
 * requests to the viewer, unanswered mentions of the viewer, the viewer's stale doing cards.
 * Other people's waits and stale cards stay out (they are the team's queue, not the viewer's).
 * Only cards the viewer can read.
 */
export async function getAttention(ctx: Ctx): Promise<AttentionResponse> {
  const access = await loadAccess(ctx);
  const me = ctx.actor.userId;
  const tz = access.org.timezone;
  const today = todayIn(tz, nowOf(ctx));
  const scope = and(eq(card.organizationId, ctx.actor.organizationId), cardReadableSql(access)) as SQL;

  const own = and(scope, responsibleSql(me)) as SQL;

  const waiting = await waitingDueCards(ctx, own, today);
  const requests = await untouchedRequestsTo(ctx, scope, me);
  const mentions = await unansweredMentions(ctx, scope, me);
  const stale = await staleDoingCards(ctx, own, {
    today,
    timezone: tz,
    staleDays: access.org.staleDays,
  });

  const people = await peopleById(ctx.db, [
    ...waiting.map((r) => r.card.ownerId),
    ...requests.map((r) => r.card.requesterId),
    ...mentions.map((r) => r.event.actorId),
    ...stale.map((r) => r.card.ownerId),
  ]);
  const person = (id: string | null) => (id ? (people.get(id) ?? null) : null);
  const head = ({ card: c, project: p }: CardRow) => ({
    ref: refOf(p.slug, c.number),
    title: c.title,
    status: c.status,
    project: toProjectRef(p),
    mine: isResponsible(c, me),
  });

  const items: AttentionItem[] = [
    ...waiting.map((r) => ({
      ...head(r),
      kind: "overdue_wait" as const,
      owner: person(r.card.ownerId),
      waiting_for: r.card.waitingFor ?? "",
      recheck_on: r.card.recheckOn as string,
      days_overdue: calendarDaysBetween(r.card.recheckOn as string, today),
    })),
    ...requests.map((r) => {
      const from = person(r.card.requesterId);
      return {
        ...head(r),
        kind: "request" as const,
        from: from ?? { handle: r.card.requesterId, name: r.card.requesterId, avatar_url: null },
        asked_at: r.card.createdAt.toISOString(),
      };
    }),
    ...mentions.map((r) => ({
      ...head(r),
      kind: "mention" as const,
      from: person(r.event.actorId) ?? { handle: r.event.actorId, name: r.event.actorId, avatar_url: null },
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

  return { day: today, items };
}
