import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * One open card (app-v3.html `li.card`): mark slot (a `ProjectMark`, an owner `Avatar` or a
 * `StatusMark`), title linking to /c/<ref> with the ref, right-aligned meta, optional fact line
 * (use `<span className="tx">` for the quoted part, e.g. "Pronto quando <tx>…</tx>").
 */
export function OpenCardRow({
  cardRef,
  title,
  mark,
  meta,
  fact,
  tag,
  small = false,
}: {
  cardRef: string;
  title: string;
  mark: ReactNode;
  /** Short label after the ref (the card's workstream). */
  tag?: string | null;
  meta?: ReactNode;
  fact?: ReactNode;
  /** 14px title, for side columns ("Acompanhando"). */
  small?: boolean;
}) {
  return (
    <li className={cn("card", small && "sm")}>
      <span className="mk">{mark}</span>
      <span className="t">
        <Link href={`/c/${cardRef}`}>{title}</Link> <span className="ref">{cardRef}</span>
        {tag ? (
          <>
            {" "}
            <span className="role">{tag}</span>
          </>
        ) : null}
      </span>
      <span className="meta">{meta}</span>
      {fact ? <p className="fact">{fact}</p> : null}
    </li>
  );
}
