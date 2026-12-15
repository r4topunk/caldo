/**
 * Card citations: card refs written in text (`SOLAR-12`), read both ways at read time. A citation is
 * not a link: nothing is stored, the text is the source. Only cards the reader can read show up, so
 * a citation never reveals that a hidden card exists.
 */
import { and, asc, eq, ilike, isNull, ne, or, sql } from "drizzle-orm";
import { card, cardEvent, project, type Card } from "@/db/schema";
import type { CardCitation, CardCitations } from "@/contracts";
import { parseCardRef, splitCardRefs } from "@/domain/card-ref";
import { type Access, type Ctx, cardReadableSql, refOf } from "./context";

type CitedText = Pick<Card, "definition" | "doneWhen" | "waitingFor" | "evidence">;

/** Card refs (not objective refs) in the texts, upper case, first seen first, without duplicates. */
export function citedRefs(texts: (string | null | undefined)[]): string[] {
  const refs: string[] = [];
  for (const text of texts) {
    if (!text) continue;
    for (const part of splitCardRefs(text)) {
      if (typeof part === "string" || part.objective) continue;
      const ref = part.ref.toUpperCase();
      if (!refs.includes(ref)) refs.push(ref);
    }
  }
  return refs;
}

const cardTexts = (c: CitedText) => [c.definition, c.doneWhen, c.waitingFor, c.evidence];

/** Readable cards of the organization by ref, keyed by upper-case ref. */
async function readableCardsByRef(ctx: Ctx, access: Access, refs: string[]) {
  const wanted = refs.map(parseCardRef).filter((r) => r !== null);
  if (wanted.length === 0) return new Map<string, CardCitation>();
  const rows = await ctx.db
    .select({ slug: project.slug, number: card.number, title: card.title, status: card.status })
    .from(card)
    .innerJoin(project, eq(card.projectId, project.id))
    .where(
      and(
        eq(card.organizationId, ctx.actor.organizationId),
        cardReadableSql(access),
        or(
          ...wanted.map(
            (r) => sql`(lower(${project.slug}) = lower(${r.slug}) and ${card.number} = ${r.number})`,
          ),
        ),
      ),
    );
  return new Map(
    rows.map((r) => {
      const ref = refOf(r.slug, r.number);
      return [ref, { ref, title: r.title, status: r.status }];
    }),
  );
}

/**
 * Both directions for one card: what its text cites and which readable cards cite it. Reverted
 * events do not count.
 */
export async function getCardCitations(
  ctx: Ctx,
  access: Access,
  target: { card: Card; projectSlug: string },
): Promise<CardCitations> {
  const self = refOf(target.projectSlug, target.card.number);
  const live = and(isNull(cardEvent.revertedAt), ne(cardEvent.type, "reverted"));

  // cites: the card's fields, then its updates oldest first.
  const ownEvents = await ctx.db
    .select({ body: cardEvent.body })
    .from(cardEvent)
    .where(and(eq(cardEvent.cardId, target.card.id), live))
    .orderBy(asc(cardEvent.createdAt), asc(cardEvent.id));
  const out = citedRefs([...cardTexts(target.card), ...ownEvents.map((e) => e.body)]).filter((r) => r !== self);
  const outCards = await readableCardsByRef(ctx, access, out);
  const cites = out.flatMap((r) => outCards.get(r) ?? []);

  // cited_by: a coarse text match in SQL, confirmed with the ref parser (SOLAR-12 is not SOLAR-120).
  const like = `%${self}%`;
  const fieldRows = await ctx.db
    .select({
      slug: project.slug,
      number: card.number,
      title: card.title,
      status: card.status,
      definition: card.definition,
      doneWhen: card.doneWhen,
      waitingFor: card.waitingFor,
      evidence: card.evidence,
      at: card.updatedAt,
    })
    .from(card)
    .innerJoin(project, eq(card.projectId, project.id))
    .where(
      and(
        eq(card.organizationId, ctx.actor.organizationId),
        ne(card.id, target.card.id),
        cardReadableSql(access),
        or(
          ilike(card.definition, like),
          ilike(card.doneWhen, like),
          ilike(card.waitingFor, like),
          ilike(card.evidence, like),
        ),
      ),
    );
  const eventRows = await ctx.db
    .select({
      slug: project.slug,
      number: card.number,
      title: card.title,
      status: card.status,
      body: cardEvent.body,
      at: cardEvent.createdAt,
    })
    .from(cardEvent)
    .innerJoin(card, eq(cardEvent.cardId, card.id))
    .innerJoin(project, eq(card.projectId, project.id))
    .where(
      and(
        eq(cardEvent.organizationId, ctx.actor.organizationId),
        ne(card.id, target.card.id),
        cardReadableSql(access),
        live,
        ilike(cardEvent.body, like),
      ),
    );

  const latest = new Map<string, { item: CardCitation; at: number }>();
  const add = (row: { slug: string; number: number; title: string; status: Card["status"] }, at: Date, texts: (string | null)[]) => {
    if (!citedRefs(texts).includes(self)) return;
    const ref = refOf(row.slug, row.number);
    const seen = latest.get(ref);
    if (!seen || seen.at < at.getTime()) latest.set(ref, { item: { ref, title: row.title, status: row.status }, at: at.getTime() });
  };
  for (const r of fieldRows) add(r, r.at, cardTexts(r));
  for (const r of eventRows) add(r, r.at, [r.body]);
  const cited_by = [...latest.values()].sort((a, b) => b.at - a.at || a.item.ref.localeCompare(b.item.ref)).map((v) => v.item);

  return { cites, cited_by };
}
