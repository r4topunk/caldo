import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/app/_lib/session";
import { PersonDayView } from "@/components/me/person-day-view";
import { DayFallback } from "@/components/fallbacks";
import { isCaldoError } from "@/domain/errors";
import { pageTitle } from "@/i18n/messages";
import { getLocale } from "@/i18n/server";
import { getPersonDay } from "@/services/person-day";

export async function generateMetadata(): Promise<Metadata> {
  return { title: pageTitle(await getLocale(), "person") };
}

type Params = Promise<{ handle: string }>;

/**
 * /u/[handle]: someone's page, like Meu dia without the agent bar and the check-in state. Unknown
 * handle or no shared project is the not-found page.
 */
export default function PersonPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<DayFallback />}>
      <PersonContent params={params} />
    </Suspense>
  );
}

async function PersonContent({ params }: { params: Params }) {
  const { ctx } = await requireUser();
  const { handle } = await params;
  const data = await getPersonDay(ctx, { handle: decodeURIComponent(handle) }).catch((e: unknown) => {
    if (isCaldoError(e) && (e.code === "not_found" || e.code === "invalid_value")) notFound();
    throw e;
  });
  return <PersonDayView data={data} now={new Date()} locale={await getLocale()} />;
}
