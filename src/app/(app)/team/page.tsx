import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/app/_lib/session";
import { TeamFallback } from "@/components/fallbacks";
import { TeamTable } from "@/components/me/team-table";
import { pageTitle } from "@/i18n/messages";
import { getLocale } from "@/i18n/server";
import { listPeople } from "@/services/person-day";

export async function generateMetadata(): Promise<Metadata> {
  return { title: pageTitle(await getLocale(), "team") };
}

/** /team (A8): work in progress per person the viewer shares a project with. */
export default function TeamPage() {
  return (
    <Suspense fallback={<TeamFallback />}>
      <TeamContent />
    </Suspense>
  );
}

async function TeamContent() {
  const { ctx } = await requireUser();
  const [data, locale] = await Promise.all([listPeople(ctx), getLocale()]);
  return <TeamTable data={data} locale={locale} />;
}
