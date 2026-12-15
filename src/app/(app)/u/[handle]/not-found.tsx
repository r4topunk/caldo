"use client";

import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { useCookieLocale } from "@/i18n/client";
import { messages } from "@/i18n/messages";

/** A handle that does not exist or that shares no project with the viewer: the same answer. */
export default function PersonNotFound() {
  const m = messages(useCookieLocale());
  return (
    <>
      <nav className="crumb" aria-label={m.common.breadcrumb}>
        <Link href="/team">
          <ArrowLeftIcon className="ic" aria-hidden="true" />
          <span>{m.shell.team}</span>
        </Link>
      </nav>
      <div className="empty">
        <h1 className="text-base font-semibold text-foreground">{m.notFound.person}</h1>
        <p className="mt-1">{m.notFound.personHint}</p>
      </div>
    </>
  );
}
