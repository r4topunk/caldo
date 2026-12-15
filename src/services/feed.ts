/**
 * Feed: events newest first across the projects the actor can read, with cursor pagination. Events
 * are ordered by the day they happened (`eventAtSql`), so one told late sits on its day.
 */
import { and, desc, eq, sql, type SQL } from "drizzle-orm";
import { card, cardEvent, project } from "@/db/schema";
import { FEED_LIMIT_DEFAULT, FEED_LIMIT_MAX, type FeedQuery, type FeedResponse } from "@/contracts";
import { decide } from "@/domain/can";
import { invalidValue, notFound } from "@/domain/errors";
import {
  type Ctx,
  cardReadableSql,
  findProject,
  findUserByHandle,
  loadAccess,
  resourceFor,
} from "./context";
import { eventAtSql, toEventOutputs } from "./events";

export type Cursor = { t: string; id: string };

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

export function decodeCursor(value: string): Cursor {
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Cursor;
    if (
      typeof parsed.t === "string" &&
      typeof parsed.id === "string" &&
      !Number.isNaN(Date.parse(parsed.t)) &&
      /^[0-9a-f-]{36}$/i.test(parsed.id)
    ) {
      return parsed;
    }
  } catch {
    // fall through
  }
  throw invalidValue("Invalid cursor.");
}

export async function getFeed(ctx: Ctx, input: FeedQuery = {}): Promise<FeedResponse> {
  const access = await loadAccess(ctx);
  const tz = access.org.timezone;
  const eventAt = eventAtSql(tz);
  const limit = Math.min(input.limit ?? FEED_LIMIT_DEFAULT, FEED_LIMIT_MAX);
  const conditions: SQL[] = [
    eq(cardEvent.organizationId, ctx.actor.organizationId),
    cardReadableSql(access),
  ];

  if (input.project) {
    const proj = await findProject(ctx, input.project);
    if (decide(access.actor, "read", resourceFor(access, proj.id)) === "no_access") {
      throw notFound(`Project not found: ${input.project}.`);
    }
    conditions.push(eq(card.projectId, proj.id));
  }
  if (input.person) {
    const person = await findUserByHandle(ctx, input.person);
    if (!person) throw notFound(`Person not found: ${input.person}.`);
    conditions.push(eq(cardEvent.actorId, person.id));
  }
  if (input.cursor) {
    const cursor = decodeCursor(input.cursor);
    conditions.push(
      sql`(${eventAt}, ${cardEvent.id}) < (${cursor.t}::timestamptz, ${cursor.id}::uuid)`,
    );
  }

  const rows = await ctx.db
    .select({ event: cardEvent, card, project, at: eventAt })
    .from(cardEvent)
    .innerJoin(card, eq(cardEvent.cardId, card.id))
    .innerJoin(project, eq(card.projectId, project.id))
    .where(and(...conditions))
    .orderBy(desc(eventAt), desc(cardEvent.id))
    .limit(limit + 1);

  const page = rows.slice(0, limit);
  const events = await toEventOutputs(
    ctx.db,
    page.map((r) => ({ event: r.event, projectSlug: r.project.slug, number: r.card.number })),
    tz,
  );
  const last = page[page.length - 1];

  return {
    events: events.map((event, i) => ({
      ...event,
      project: page[i].project.slug,
      card_title: page[i].card.title,
    })),
    next_cursor:
      rows.length > limit && last
        ? encodeCursor({ t: last.at.toISOString(), id: last.event.id })
        : null,
  };
}
