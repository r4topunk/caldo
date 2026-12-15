import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/app/_lib/session";
import { CardFallback } from "@/components/fallbacks";
import { CardPage } from "@/components/feed/card-page";
import { isCaldoError } from "@/domain/errors";
import { pageTitle } from "@/i18n/messages";
import { getLocale } from "@/i18n/server";
import { getCardPage } from "@/services/card-page";
import "./card.css";

export async function generateMetadata(): Promise<Metadata> {
  return { title: pageTitle(await getLocale(), "card") };
}

/** /c/[ref]: one card, read-only. Unknown ref or no access is the not-found page. */
export default function CardRoute({ params }: PageProps<"/c/[ref]">) {
  return (
    <Suspense fallback={<CardFallback />}>
      <CardContent params={params} />
    </Suspense>
  );
}

async function CardContent({ params }: { params: PageProps<"/c/[ref]">["params"] }) {
  const { ctx } = await requireUser();
  const { ref } = await params;
  const data = await getCardPage(ctx, { ref: decodeURIComponent(ref) }).catch((e: unknown) => {
    if (isCaldoError(e) && e.code === "not_found") notFound();
    throw e;
  });
  return <CardPage data={data} locale={await getLocale()} />;
}
