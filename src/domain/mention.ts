/**
 * Mentions in update text: `@handle`. The `@` must start the text or follow a character that is
 * not part of a word, an address or a path (so `ana@x.com` and `github.com/@x` are not mentions).
 * Trailing `.`, `_` and `-` belong to the sentence, not the handle ("valeu @xvito.").
 * Pure: the server parses with it before writing, the UI splits with it to link the handles.
 */

const MENTION = /(^|[^A-Za-z0-9_@./-])@([A-Za-z0-9][A-Za-z0-9_.-]{0,63})/g;

export type MentionPart = string | { handle: string };

/** Splits text into plain strings and mentions, in order. Joining them gives the text back. */
export function splitMentions(text: string): MentionPart[] {
  const parts: MentionPart[] = [];
  let last = 0;
  for (const m of text.matchAll(MENTION)) {
    const handle = m[2].replace(/[._-]+$/, "");
    const start = (m.index ?? 0) + m[1].length;
    if (start > last) parts.push(text.slice(last, start));
    parts.push({ handle });
    last = start + 1 + handle.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** Distinct handles mentioned in the text (case-insensitive), in order of first appearance. */
export function parseMentions(text: string): string[] {
  const seen = new Map<string, string>();
  for (const part of splitMentions(text)) {
    if (typeof part === "string") continue;
    const key = part.handle.toLowerCase();
    if (!seen.has(key)) seen.set(key, part.handle);
  }
  return [...seen.values()];
}
