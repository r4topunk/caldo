import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/app/_lib/session";
import { type CardsState, cardsQuery, parseCardsParams } from "@/components/cards/cards-url";
import { CardsView } from "@/components/cards/cards-view";
import { CardsFallback } from "@/components/fallbacks";
import type { CardQueryResponse } from "@/contracts";
import { isCaldoError } from "@/domain/errors";
import { pageTitle } from "@/i18n/messages";
import { getLocale } from "@/i18n/server";
import { queryCards } from "@/services/card-query";
import type { Ctx } from "@/services/context";
import "./cards.css";

export async function generateMetadata(): Promise<Metadata> {
  return { title: pageTitle(await getLocale(), "cards") };
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** /cards: the whole query in the URL, read behind a Suspense boundary (cacheComponents). */
export default function CardsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<CardsFallback />}>
      <CardsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function CardsContent({ searchParams }: { searchParams: SearchParams }) {
  const { ctx } = await requireUser();
  const { data, state } = await load(ctx, parseCardsParams(await searchParams));
  return <CardsView data={data} state={state} locale={await getLocale()} />;
}

/**
 * The query for the URL state. A project, workstream or person the viewer cannot see (a stale or
 * edited link) is dropped instead of failing the page, like the feed's filters.
 */
async function load(ctx: Ctx, state: CardsState): Promise<{ data: CardQueryResponse; state: CardsState }> {
  try {
    return { data: await queryCards(ctx, cardsQuery(state)), state };
  } catch (e) {
    if (!isCaldoError(e) || e.code !== "not_found") throw e;
  }
  const loose: CardsState = { ...state, project: null, workstream: null, owner: null, requester: null };
  const all = await queryCards(ctx, cardsQuery(loose));
  const project = all.filters.projects.some((p) => p.slug.toLowerCase() === state.project) ? state.project : null;
  const known = (h: string | null) =>
    h && all.filters.people.some((p) => p.handle.toLowerCase() === h) ? h : null;
  const valid: CardsState = { ...state, project, owner: known(state.owner), requester: known(state.requester) };
  if (!valid.project && !valid.owner && !valid.requester) return { data: all, state: loose };
  try {
    return { data: await queryCards(ctx, cardsQuery(valid)), state: valid };
  } catch (e) {
    // An unknown workstream of a valid project: keep the project, drop the workstream.
    if (!isCaldoError(e) || e.code !== "not_found" || !valid.workstream) throw e;
  }
  const noWorkstream: CardsState = { ...valid, workstream: null };
  return { data: await queryCards(ctx, cardsQuery(noWorkstream)), state: noWorkstream };
}
