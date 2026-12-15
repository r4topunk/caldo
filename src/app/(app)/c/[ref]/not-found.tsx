"use client";

import { CardsCrumb } from "@/components/fallbacks";
import { useCookieLocale } from "@/i18n/client";
import { messages } from "@/i18n/messages";

/** A ref that does not exist or that the viewer cannot read: the same answer for both. */
export default function CardNotFound() {
  const m = messages(useCookieLocale()).notFound;
  return (
    <>
      <CardsCrumb />
      <div className="empty">
        <h1 className="text-base font-semibold text-foreground">{m.card}</h1>
        <p className="mt-1">{m.cardHint}</p>
      </div>
    </>
  );
}
