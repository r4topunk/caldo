"use client";

import Link from "next/link";
import { type CSSProperties, type ReactNode, createContext, use, useState } from "react";
import type { Person } from "@/contracts";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";
import { cn } from "@/lib/utils";
import { Avatar } from "./marks";

/** One card of a burst: what the list shows of it. */
export type BurstCard = { id: string; ref: string; title: string; owner: Person | null };

/** Cards a burst lists before "+N cards". */
const BURST_SHOWN = 5;

/** Whether the viewer opened this burst (compact density): then every card shows at once. */
const OpenContext = createContext(false);

/**
 * The row of a burst (activity-row.tsx BurstRow). Compact density keeps it one line; a click
 * anywhere on it (a button under the row's content, so the links on top still work) opens that
 * row alone: its line stays as it is and all its cards show under it; another click folds it
 * back (caldo.css `.ev.burst.open`).
 * In comfortable density the button is hidden and the row is always open.
 */
export function BurstItem({
  label,
  fresh,
  index,
  children,
}: {
  label: string;
  fresh: boolean;
  index: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className={cn("ev lo burst", fresh && "unseen", open && "open")} style={{ "--i": index } as CSSProperties}>
      <button type="button" className="burst-hit" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)} />
      <OpenContext value={open}>{children}</OpenContext>
    </li>
  );
}

/**
 * The cards of a burst, each as ref, title (a link to the card) and current owner: the first
 * BURST_SHOWN, the rest behind "+N cards"; all of them in a burst the viewer opened.
 */
export function BurstCards({ cards, viewer, locale }: { cards: BurstCard[]; viewer: string; locale: Locale }) {
  const m = messages(locale);
  const open = use(OpenContext);
  const item = (c: BurstCard) => (
    <li key={c.id}>
      <span className="ref">{c.ref}</span>{" "}
      <Link href={`/c/${c.ref}`} className="tt">
        {c.title}
      </Link>{" "}
      <span className="own">
        <span className="sr-only">{m.card.owner}: </span>
        {c.owner ? (
          <>
            <Avatar person={c.owner} viewer={viewer} locale={locale} decorative />
            <span className="nm">{c.owner.handle === viewer ? m.common.you : c.owner.name}</span>
          </>
        ) : (
          <span className="nm">{m.card.noOwner}</span>
        )}
      </span>
    </li>
  );
  if (open) return <ul className="evburst">{cards.map(item)}</ul>;
  const rest = cards.slice(BURST_SHOWN);
  return (
    <>
      <ul className="evburst">{cards.slice(0, BURST_SHOWN).map(item)}</ul>
      {rest.length > 0 ? (
        <details className="evburst-more">
          <summary>{m.feed.moreCards(rest.length)}</summary>
          <ul className="evburst">{rest.map(item)}</ul>
        </details>
      ) : null}
    </>
  );
}
