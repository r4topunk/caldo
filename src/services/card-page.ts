/**
 * Card page read (`/c/[ref]`): the card, its people and project as the UI shows them, its
 * subtasks and followers, and every event in the feed's shape (newest first, by the day it happened).
 * Read-only; authorization through `can()` like
 * `get_card`, so a card the viewer cannot read is `not_found`.
 */
import { asc, desc, eq } from "drizzle-orm";
import { cardEvent, cardFollow, subtask, user } from "@/db/schema";
import type { CardPageResponse } from "@/contracts";
import { authorize } from "@/domain/can";
import { describeLink } from "@/domain/link";
import { todayIn } from "@/domain/size";
import {
  type Ctx,
  type Person,
  findCardByRef,
  loadAccess,
  nowOf,
  refOf,
  resourceFor,
  toPerson,
  toProjectRef,
} from "./context";
import { eventAtSql } from "./events";
import { isRequest, linksOf, toFeedEvents } from "./project-feed";
import { workstreamsById } from "./workstreams";
import { cardObjectiveItem, projectObjectiveFlags } from "./objectives";
import { getCardCitations } from "./card-mentions";

const isUrl = (v: string | null): v is string => !!v && /^https?:\/\/\S+$/i.test(v.trim());

export async function getCardPage(ctx: Ctx, input: { ref: string }): Promise<CardPageResponse> {
  const access = await loadAccess(ctx);
  const found = await findCardByRef(ctx, input.ref);
  authorize(access.actor, "read", resourceFor(access, found.project.id, found.card));
  const c = found.card;

  const events = await ctx.db
    .select()
    .from(cardEvent)
    .where(eq(cardEvent.cardId, c.id))
    .orderBy(desc(eventAtSql(access.org.timezone)), desc(cardEvent.createdAt), desc(cardEvent.id));

  const subtasks = await ctx.db
    .select()
    .from(subtask)
    .where(eq(subtask.cardId, c.id))
    .orderBy(asc(subtask.position), asc(subtask.createdAt));
  const follows = await ctx.db
    .select({ userId: cardFollow.userId })
    .from(cardFollow)
    .where(eq(cardFollow.cardId, c.id))
    .orderBy(asc(cardFollow.createdAt), asc(cardFollow.userId));

  const users = await ctx.db
    .select()
    .from(user)
    .where(eq(user.organizationId, ctx.actor.organizationId));
  const people = new Map(users.map((u) => [u.id, toPerson(u)]));
  const person = (id: string): Person => people.get(id) ?? { handle: id, name: id, avatar_url: null };
  const objectiveFlags = await projectObjectiveFlags(ctx.db, found.project.id);

  const evidence = c.status === "done" ? c.evidence : null;
  return {
    today: todayIn(access.org.timezone, nowOf(ctx)),
    timezone: access.org.timezone,
    viewer: person(ctx.actor.userId),
    project: toProjectRef(found.project),
    workstream: c.workstreamId ? ((await workstreamsById(ctx.db, [c.workstreamId])).get(c.workstreamId) ?? null) : null,
    objective: await cardObjectiveItem(ctx, access, c, found.project, person),
    project_has_objectives: c.objectiveId !== null || objectiveFlags.any,
    project_has_active_objectives: objectiveFlags.active,
    card: {
      ref: refOf(found.project.slug, c.number),
      title: c.title,
      definition: c.definition,
      status: c.status,
      outcome: isRequest(c) ? "request" : c.status,
      owner: c.ownerId ? person(c.ownerId) : null,
      co_owners: c.coOwnerIds.map(person),
      requester: person(c.requesterId),
      due_on: c.dueOn,
      done_when: c.doneWhen,
      waiting_for: c.status === "waiting" ? c.waitingFor : null,
      recheck_on: c.status === "waiting" ? c.recheckOn : null,
      evidence: evidence && !isUrl(evidence) ? evidence : null,
      evidence_link: isUrl(evidence)
        ? { url: evidence.trim(), ...describeLink(evidence), evidence: true }
        : null,
      size: c.size,
      started_at: c.startedAt?.toISOString() ?? null,
      created_at: c.createdAt.toISOString(),
      created_via: c.createdVia,
    },
    subtasks: subtasks.map((s) => ({ id: s.id, title: s.title, done: s.doneAt !== null })),
    followers: follows.map((f) => person(f.userId)),
    events: toFeedEvents(c, events, person, access.org.timezone),
    links: linksOf(events),
    citations: await getCardCitations(ctx, access, { card: c, projectSlug: found.project.slug }),
  };
}
