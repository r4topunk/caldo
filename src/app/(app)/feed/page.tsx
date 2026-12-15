import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { requireUser } from "@/app/_lib/session";
import { type ActivityState, parseActivityParams } from "@/components/feed/activity-url";
import { ActivityView } from "@/components/feed/activity-view";
import { DENSITY_COOKIE, type Density, parseDensity } from "@/components/feed/density";
import { FeedFallback } from "@/components/fallbacks";
import { pageTitle } from "@/i18n/messages";
import { getLocale } from "@/i18n/server";
import { getActivity } from "@/services/activity";
import type { Ctx } from "@/services/context";
import { markActivitySeenAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: pageTitle(await getLocale(), "feed") };
}

type Params = Awaited<PageProps<"/feed">["searchParams"]>;

/**
 * /feed (Atividade), the app's one screen: the timeline, state in the URL, read behind a Suspense
 * boundary (cacheComponents). The row density is the viewer's cookie, read here so the first paint
 * already has it.
 */
export default function FeedPage({ searchParams }: PageProps<"/feed">) {
  return (
    <Suspense fallback={<FeedFallback />}>
      <FeedContent searchParams={searchParams} />
    </Suspense>
  );
}

async function FeedContent({ searchParams }: { searchParams: PageProps<"/feed">["searchParams"] }) {
  const { ctx } = await requireUser();
  const density = parseDensity((await cookies()).get(DENSITY_COOKIE)?.value);
  return <TimelineContent ctx={ctx} params={await searchParams} density={density} />;
}

async function TimelineContent({ ctx, params, density }: { ctx: Ctx; params: Params; density: Density }) {
  const requested = parseActivityParams(params);
  const activity = await getActivity(ctx, {
    period: requested.period,
    q: requested.q || undefined,
    projects: requested.projects,
    workstreams: requested.ws,
    people: requested.people,
    types: requested.types,
    statuses: requested.statuses,
  });
  // The service drops projects, workstreams and people the viewer cannot see (a stale or edited
  // link); the page shows what was applied.
  const state: ActivityState = {
    ...requested,
    projects: activity.filters.projects,
    ws: activity.filters.workstreams,
    people: activity.filters.people,
  };
  return (
    <ActivityView
      activity={activity}
      state={state}
      density={density}
      markSeen={markActivitySeenAction}
      locale={await getLocale()}
    />
  );
}
