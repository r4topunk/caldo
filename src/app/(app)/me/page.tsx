import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/app/_lib/session";
import { DayFallback } from "@/components/fallbacks";
import { ConnectNotice } from "@/components/me/connect-notice";
import { PersonDayView } from "@/components/me/person-day-view";
import { pageTitle } from "@/i18n/messages";
import { getLocale } from "@/i18n/server";
import { latestAgentUse } from "@/services/connections";
import { getMyDay } from "@/services/person-day";

export async function generateMetadata(): Promise<Metadata> {
  return { title: pageTitle(await getLocale(), "me") };
}

/** /me (A2, the home): the viewer's day, read behind a Suspense boundary (cacheComponents). */
export default function MePage() {
  return (
    <Suspense fallback={<DayFallback own />}>
      <MeContent />
    </Suspense>
  );
}

async function MeContent() {
  const { ctx } = await requireUser();
  const [data, agent, locale] = await Promise.all([getMyDay(ctx), latestAgentUse(ctx), getLocale()]);
  return (
    <PersonDayView
      data={data}
      now={new Date()}
      notice={agent ? undefined : <ConnectNotice locale={locale} />}
      locale={locale}
    />
  );
}
