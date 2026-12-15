import { InboxIcon } from "lucide-react";
import type { Outcome } from "@/contracts";
import { cn } from "@/lib/utils";
import type { Locale } from "@/i18n/locale";
import { feedWords } from "./words";

/**
 * Six statuses, six silhouettes (pastel.md "Status marks"): broken ring, ring, triangle, solid
 * square, check, slashed ring. Hand-authored on purpose: a shape system that must survive without
 * color. A request uses Lucide `inbox`. Always decorative: the status word sits next to it.
 */
export function StatusMark({ outcome, className }: { outcome: Outcome; className?: string }) {
  const cls = cn("ic", `s-${outcome}`, className);
  if (outcome === "request") return <InboxIcon className={cls} aria-hidden="true" />;
  return (
    <svg className={cls} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {outcome === "inbox" ? (
        <circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeDasharray="2.3 2.1" />
      ) : outcome === "todo" ? (
        <circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.7" />
      ) : outcome === "doing" ? (
        <path d="M4.6 2.9 13 8l-8.4 5.1z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      ) : outcome === "waiting" ? (
        <path
          fill="currentColor"
          fillRule="evenodd"
          d="M4.8 1.8h6.4a3 3 0 0 1 3 3v6.4a3 3 0 0 1-3 3H4.8a3 3 0 0 1-3-3V4.8a3 3 0 0 1 3-3zM5.6 5.2v5.6h1.7V5.2zm3.1 0v5.6h1.7V5.2z"
        />
      ) : outcome === "done" ? (
        <path d="M2.6 8.6l3.6 3.6 7.2-8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <>
          <circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M2.2 13.8 13.8 2.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

/** Status chip (card page): pastel fill, mark and word in the status ink. */
export function StatusChip({ outcome, locale }: { outcome: Outcome; locale: Locale }) {
  return (
    <span className={cn("chip", `st-${outcome}`)}>
      <StatusMark outcome={outcome} />
      <span>{feedWords(locale).outcome[outcome]}</span>
    </span>
  );
}
