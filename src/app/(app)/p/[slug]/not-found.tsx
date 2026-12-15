"use client";

import Link from "next/link";
import { useCookieLocale } from "@/i18n/client";
import { messages } from "@/i18n/messages";

/** A slug that does not exist or a project the viewer cannot read: the same answer for both. */
export default function ProjectNotFound() {
  const m = messages(useCookieLocale());
  return (
    <div className="empty">
      <h1 className="text-base font-semibold text-foreground">{m.notFound.project}</h1>
      <p className="mt-1">
        {m.notFound.projectHint}{" "}
        <Link className="act" href="/me">
          {m.meta.me}
        </Link>
        .
      </p>
    </div>
  );
}
