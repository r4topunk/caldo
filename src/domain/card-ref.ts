/**
 * Card references in free text: `GROVE-34`, a project slug (upper case letters and digits, 2 to 20,
 * starting with a letter, see NewProjectSlugSchema) and the card number. A reference is not one
 * when it sits inside an inline code span (`...`), inside a URL, or glued to a word, a path, a
 * domain or a longer dash chain ("GROVE-34-x", "a/GROVE-34", "GROVE-34.md", "x-GROVE-34").
 * Common standard names that share the shape (UTF-8, ERC-20, EIP-7702, SHA-256) are not cards.
 * The number has no leading zero and at most 9 digits, so it always fits `card.number` (int4):
 * "ID-99999999999" or "SOLAR-007" stay plain text.
 * Objective references (`SOLAR-O1`: the slug, `-O` and the number) follow the same rules and come out
 * as `{ ref, objective: true }`.
 * Pure: the UI splits with it to link card references to /c/:ref and objective references to the
 * project page filtered by that objective.
 */

const URL_OR_CODE = /`[^`\n]*`|(?:https?:\/\/|www\.)[^\s<>"')\]]+/g;
const CARD_REF = /(?<![A-Za-z0-9_\-./@#=?&%~:])[A-Z][A-Z0-9]{1,19}-O?[1-9]\d{0,8}(?![A-Za-z0-9_/]|-[A-Za-z0-9]|\.[A-Za-z0-9])/g;

/** Prefixes of well-known standards and formats that look like a card ref (UTF-8, ERC-20, ...). */
const NOT_PROJECTS = new Set([
  "AES", "BIP", "CVE", "EIP", "ERC", "GPT", "HTTP", "IPV", "ISO", "MD", "RFC", "SHA", "UTC", "UTF", "WCAG",
]);

export type CardRefPart = string | { ref: string; objective?: true };

/** Largest value of a Postgres int4, the type of `card.number`. */
const MAX_CARD_NUMBER = 2_147_483_647;

/**
 * Splits a typed ref ("solar-42", any case) into project slug and card number, or null when it is not
 * one: no `-<digits>` suffix, or a number that is not a positive int4 (looking it up would make
 * Postgres fail with "out of range" instead of finding nothing).
 */
export function parseCardRef(ref: string): { slug: string; number: number } | null {
  const match = /^(.+)-(\d+)$/.exec(ref.trim());
  if (!match) return null;
  const number = Number(match[2]);
  if (!Number.isSafeInteger(number) || number < 1 || number > MAX_CARD_NUMBER) return null;
  return { slug: match[1], number };
}

/**
 * Splits text into plain strings, card references and objective references (`objective: true`), in
 * order. Joining them gives the text back.
 */
export function splitCardRefs(text: string): CardRefPart[] {
  const parts: CardRefPart[] = [];
  const push = (s: string) => {
    if (!s) return;
    const last = parts[parts.length - 1];
    if (typeof last === "string") parts[parts.length - 1] = last + s;
    else parts.push(s);
  };
  const scan = (chunk: string) => {
    let last = 0;
    for (const m of chunk.matchAll(CARD_REF)) {
      const start = m.index ?? 0;
      const slug = m[0].slice(0, m[0].lastIndexOf("-"));
      if (NOT_PROJECTS.has(slug)) continue;
      push(chunk.slice(last, start));
      parts.push(/-O\d+$/.test(m[0]) ? { ref: m[0], objective: true } : { ref: m[0] });
      last = start + m[0].length;
    }
    push(chunk.slice(last));
  };
  // URLs and code spans are copied as they are; a lookbehind cannot see across them.
  let last = 0;
  for (const m of text.matchAll(URL_OR_CODE)) {
    const start = m.index ?? 0;
    scan(text.slice(last, start));
    push(m[0]);
    last = start + m[0].length;
  }
  scan(text.slice(last));
  return parts;
}
