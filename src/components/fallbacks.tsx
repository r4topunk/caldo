"use client";

/**
 * Suspense fallbacks and boundary pieces that render in the static shell, before any server data:
 * they read the locale cookie (useCookieLocale) instead of the session.
 */
import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { CardsSkeleton } from "@/components/cards/cards-view";
import { CardPageSkeleton } from "@/components/feed/card-page";
import { FeedSkeleton } from "@/components/feed/feed-skeleton";
import { DaySkeleton, TeamSkeleton } from "@/components/me/skeletons";
import { meWords } from "@/components/me/words";
import { ProjectSkeleton } from "@/components/project/project-view";
import { Sidebar } from "@/components/shell/sidebar";
import { PageHead } from "@/components/ui-caldo";
import { useCookieLocale } from "@/i18n/client";
import { messages } from "@/i18n/messages";

export function SidebarFallback() {
  return <Sidebar data={null} path={null} locale={useCookieLocale()} />;
}

export function FeedFallback() {
  return <FeedSkeleton locale={useCookieLocale()} />;
}

/** Meu dia (`own`) or someone's page. */
export function DayFallback({ own = false }: { own?: boolean }) {
  const locale = useCookieLocale();
  return <DaySkeleton title={own ? meWords(locale).ui.myDay : undefined} locale={locale} />;
}

export function TeamFallback() {
  return <TeamSkeleton locale={useCookieLocale()} />;
}

export function CardsFallback() {
  return <CardsSkeleton locale={useCookieLocale()} />;
}

export function CardFallback() {
  return <CardPageSkeleton locale={useCookieLocale()} />;
}

export function ProjectFallback() {
  return <ProjectSkeleton locale={useCookieLocale()} />;
}

export function AdminFallback() {
  const m = messages(useCookieLocale());
  return (
    <div aria-busy="true">
      <PageHead title={m.meta.admin} />
      <p className="note">{m.common.loading}</p>
    </div>
  );
}

/** "Carregando…" as a note (`aria-busy`), or a page head plus the note. */
export function LoadingNote({ head }: { head?: "agents" | "connect" | "settings" }) {
  const m = messages(useCookieLocale());
  const title = head === "agents" ? m.agents : head === "connect" ? m.connect : head === "settings" ? m.settings : null;
  return (
    <>
      {title ? <PageHead title={title.title} sub={title.sub} /> : null}
      <p className="note" aria-busy="true">
        {m.common.loading}
      </p>
    </>
  );
}

/** The way back to /cards at the top of the card page's error and not-found states. */
export function CardsCrumb() {
  const m = messages(useCookieLocale());
  return (
    <nav className="crumb" aria-label={m.common.breadcrumb}>
      <Link href="/cards">
        <ArrowLeftIcon className="ic" aria-hidden="true" />
        <span>{m.shell.cards}</span>
      </Link>
    </nav>
  );
}
