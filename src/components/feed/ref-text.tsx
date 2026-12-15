import Link from "next/link";
import { splitCardRefs } from "@/domain/card-ref";

/** The project page filtered by one objective: SOLAR-O1 → /p/solar?objective=SOLAR-O1. */
export function objectiveHref(ref: string): string {
  const slug = ref.slice(0, ref.lastIndexOf("-")).toLowerCase();
  return `/p/${slug}?objective=${ref.toUpperCase()}`;
}

/**
 * Free text with each card reference (GROVE-34) linked to the card page, and each objective
 * reference (SOLAR-O1) linked to its project page filtered by that objective.
 */
export function RefText({ text }: { text: string }) {
  return splitCardRefs(text).map((part, i) =>
    typeof part === "string" ? (
      part
    ) : (
      <Link key={i} href={part.objective ? objectiveHref(part.ref) : `/c/${part.ref}`} className="card-ref">
        {part.ref}
      </Link>
    ),
  );
}
