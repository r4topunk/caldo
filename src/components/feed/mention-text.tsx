import Link from "next/link";
import { splitMentions } from "@/domain/mention";
import { RefText } from "./ref-text";

/**
 * Update text with each `@handle` linked to the person's page. Only for `update` events: the server checked their
 * mentions on write, so every handle there is a person who reads the card. A mention of the viewer
 * is brand blue ("you"); the others are bold text. Card references in the rest of the text are linked.
 */
export function MentionText({ text, viewer }: { text: string; viewer?: string }) {
  const me = viewer?.toLowerCase();
  return splitMentions(text).map((part, i) =>
    typeof part === "string" ? (
      <RefText key={i} text={part} />
    ) : (
      <Link
        key={i}
        href={part.handle.toLowerCase() === me ? "/me" : `/u/${part.handle}`}
        className={part.handle.toLowerCase() === me ? "mention me" : "mention"}
      >
        @{part.handle}
      </Link>
    ),
  );
}

/** The event detail: card references linked, and mentions marked when the event is an update. */
export function EventDetailText({ kind, text, viewer }: { kind: string; text: string; viewer?: string }) {
  return kind === "update" ? <MentionText text={text} viewer={viewer} /> : <RefText text={text} />;
}
