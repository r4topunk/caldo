import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/app/_lib/session";
import { ProjectFallback } from "@/components/fallbacks";
import { ProjectView } from "@/components/project/project-view";
import { parseProjectParams } from "@/components/project/words";
import { isCaldoError } from "@/domain/errors";
import { pageTitle } from "@/i18n/messages";
import { getLocale } from "@/i18n/server";
import { getProjectPage } from "@/services/project-page";
import "./project.css";

export async function generateMetadata(): Promise<Metadata> {
  return { title: pageTitle(await getLocale(), "project") };
}

type Params = Promise<{ slug: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * /p/[slug] (app-v3.html, A3): open cards grouped by status, then done, activity and people as
 * tabs in the URL (`?tab=done&weeks=8`, `?tab=activity&period=day`); `?workstream=portal` narrows
 * the open and done tabs to one workstream ("frente"), `?objective=SOLAR-O1` (or `none`) to one
 * objective; `?tab=objectives` lists the closed objectives. Read behind Suspense.
 * An unknown slug or a project the viewer cannot read is the not-found page.
 */
export default function ProjectRoute({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <Suspense fallback={<ProjectFallback />}>
      <ProjectContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ProjectContent({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { ctx } = await requireUser();
  const { slug } = await params;
  const query = await searchParams;
  const state = parseProjectParams(query);
  const data = await getProjectPage(ctx, {
    slug: decodeURIComponent(slug),
    tab: state.tab,
    weeks: state.weeks,
    period: state.period,
    workstream: state.workstream,
    objective: state.objective,
  }).catch((e: unknown) => {
    if (isCaldoError(e) && (e.code === "not_found" || e.code === "invalid_value")) notFound();
    throw e;
  });
  return <ProjectView data={data} query={query} now={new Date()} locale={await getLocale()} />;
}
