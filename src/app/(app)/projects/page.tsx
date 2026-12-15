import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/app/_lib/session";
import { TeamFallback } from "@/components/fallbacks";
import { ProjectDirectory } from "@/components/projects/directory";
import { pageTitle } from "@/i18n/messages";
import { getLocale } from "@/i18n/server";
import { listProjects } from "@/services/projects";

export async function generateMetadata(): Promise<Metadata> {
  return { title: pageTitle(await getLocale(), "projects") };
}

/** /projects (CALDO-48): projects the viewer can see; join an open one, leave one of theirs. */
export default function ProjectsPage() {
  return (
    <Suspense fallback={<TeamFallback />}>
      <ProjectsContent />
    </Suspense>
  );
}

async function ProjectsContent() {
  const { ctx } = await requireUser();
  const [data, locale] = await Promise.all([listProjects(ctx), getLocale()]);
  return <ProjectDirectory data={data} locale={locale} />;
}
