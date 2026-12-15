/**
 * Mentions (`@handle`) in `log_update` text. Written to `card_event_mention`; read by `check_in`
 * (section `mentions`) and the attention queue (kind `mention`).
 */
import { and, desc, eq, inArray, isNull, ne, sql, type SQL } from "drizzle-orm";
import { card, cardEvent, cardEventMention, orgMember, project, projectMember, user } from "@/db/schema";
import type { Card, CardEvent, Project } from "@/db/schema";
import type { Db } from "@/db/types";
import { invalidValue } from "@/domain/errors";
import { OPEN_STATUSES } from "@/domain/open-card";
import { parseMentions } from "@/domain/mention";
import { isResponsible } from "@/domain/can";
import { type Ctx, projectPeople, similarHandles, validPeopleSentence } from "./context";

export type MentionRow = { event: CardEvent; card: Card; project: Project };

/**
 * User ids of the people the text mentions, other than the actor. Every mentioned person must be
 * in the organization and able to read the card (the same rule as `cardReadableSql`), otherwise
 * `invalid_value` naming each problem; when a handle is unknown, it also lists the project's people.
 */
export async function resolveMentions(
  ctx: Ctx,
  text: string,
  target: { card: Card; project: Project },
): Promise<string[]> {
  const handles = parseMentions(text);
  if (handles.length === 0) return [];
  const rows = await ctx.db
    .select({
      id: user.id,
      handle: user.handle,
      orgRole: orgMember.role,
      projectRole: projectMember.role,
    })
    .from(user)
    .leftJoin(
      orgMember,
      and(eq(orgMember.organizationId, ctx.actor.organizationId), eq(orgMember.userId, user.id)),
    )
    .leftJoin(
      projectMember,
      and(eq(projectMember.projectId, target.project.id), eq(projectMember.userId, user.id)),
    )
    .where(
      and(
        eq(user.organizationId, ctx.actor.organizationId),
        inArray(
          sql`lower(${user.handle})`,
          handles.map((h) => h.toLowerCase()),
        ),
      ),
    );
  const byHandle = new Map(rows.map((r) => [r.handle.toLowerCase(), r]));

  const ids: string[] = [];
  const problems: string[] = [];
  let unknown = false;
  for (const handle of handles) {
    const row = byHandle.get(handle.toLowerCase());
    if (!row || !row.orgRole) {
      const similar = await similarHandles(ctx, handle);
      problems.push(`@${handle} (person not found${similar ? `; did you mean ${similar}?` : ""})`);
      unknown = true;
      continue;
    }
    if (row.id === ctx.actor.userId) continue;
    const { personalOwnerId } = target.project;
    const reads = personalOwnerId
      ? personalOwnerId === row.id
      : row.orgRole === "admin" ||
        row.projectRole !== null ||
        isResponsible(target.card, row.id) ||
        target.card.requesterId === row.id;
    if (!reads) problems.push(`@${row.handle} (no access to project ${target.project.slug})`);
    else ids.push(row.id);
  }
  if (problems.length > 0) {
    const message = `Cannot mention: ${problems.join("; ")}.`;
    if (!unknown) throw invalidValue(message);
    const people = await projectPeople(ctx, target.project.id, target.card);
    throw invalidValue(`${message} ${validPeopleSentence(people)}`);
  }
  return ids;
}

/** Records the mentions of an event. Pass the transaction as `db` inside one. */
export async function insertMentions(db: Db, ctx: Ctx, eventId: string, userIds: string[]) {
  if (userIds.length === 0) return;
  await db.insert(cardEventMention).values(
    userIds.map((userId) => ({ organizationId: ctx.actor.organizationId, eventId, userId })),
  );
}

/** Live (not reverted) events by someone else that mention `userId`, on cards matching `scope`. */
function mentionsOf(userId: string, scope: SQL) {
  return and(
    scope,
    eq(cardEventMention.userId, userId),
    ne(cardEvent.actorId, userId),
    isNull(cardEvent.revertedAt),
  ) as SQL;
}

/** Events mentioning `userId` on cards matching `scope` (add a `since` there), oldest first. */
export async function mentionEvents(ctx: Ctx, scope: SQL, userId: string): Promise<MentionRow[]> {
  const rows = await ctx.db
    .select({ event: cardEvent, card, project })
    .from(cardEventMention)
    .innerJoin(cardEvent, eq(cardEventMention.eventId, cardEvent.id))
    .innerJoin(card, eq(cardEvent.cardId, card.id))
    .innerJoin(project, eq(card.projectId, project.id))
    .where(mentionsOf(userId, scope))
    .orderBy(desc(cardEvent.createdAt), desc(cardEvent.id));
  return rows.reverse();
}

/**
 * Per open card (inbox, todo, doing, waiting) matching `scope`, the latest event mentioning `userId`
 * that they have not answered: no event of theirs on that card was recorded after it. Mentions on
 * done or discarded cards are left out. Oldest mention first.
 */
export async function unansweredMentions(ctx: Ctx, scope: SQL, userId: string): Promise<MentionRow[]> {
  const rows = await ctx.db
    .select({ event: cardEvent, card, project })
    .from(cardEventMention)
    .innerJoin(cardEvent, eq(cardEventMention.eventId, cardEvent.id))
    .innerJoin(card, eq(cardEvent.cardId, card.id))
    .innerJoin(project, eq(card.projectId, project.id))
    .where(
      and(
        mentionsOf(userId, scope),
        inArray(card.status, [...OPEN_STATUSES]),
        sql`not exists (select 1 from ${cardEvent} as answer where answer.card_id = ${cardEvent.cardId} and answer.actor_id = ${userId} and answer.created_at > ${cardEvent.createdAt})`,
      ),
    )
    .orderBy(desc(cardEvent.createdAt), desc(cardEvent.id));
  const latest = new Map<string, MentionRow>();
  for (const row of rows) if (!latest.has(row.card.id)) latest.set(row.card.id, row);
  return [...latest.values()].reverse();
}
