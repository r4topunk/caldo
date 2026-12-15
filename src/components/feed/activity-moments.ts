import type { ActivityEvent, FeedCardEvent, LinkChip, Person } from "@/contracts";
import { parseMentions } from "@/domain/mention";
import type { Status } from "@/domain/status";
import { feedWords, type FeedWords } from "./words";

/**
 * The timeline groups what one person did in one sitting so the feed reads as what happened, not
 * as every write:
 *
 * - a moment: one person on one card, events less than MOMENT_GAP apart on the same day. It shows
 *   once, phrased by its most telling event (done beats a status move beats a plain update), with
 *   the latest update text and "+N registros antes" for the earlier ones;
 * - a burst: BURST_MIN or more cards one person opened back to back (created or asked, nothing
 *   written on them), less than BURST_GAP apart. It shows as one item listing the cards.
 *
 * Input and output are newest first, within one day.
 */
export const MOMENT_GAP_MS = 30 * 60_000;
export const BURST_GAP_MS = 20 * 60_000;
export const BURST_MIN = 3;

export type Moment = {
  kind: "moment";
  /** Newest first. */
  events: ActivityEvent[];
  /** The event that phrases the moment. */
  headline: ActivityEvent;
  /** The text under the line: the latest update, else the headline's own detail. */
  update: FeedCardEvent | null;
  /** Updates before the one shown. */
  earlierUpdates: number;
  links: LinkChip[];
};

export type Burst = { kind: "burst"; moments: Moment[] };
export type TimelineItem = Moment | Burst;

const RANK: Record<FeedCardEvent["kind"], number> = {
  recorded_done: 0,
  done: 1,
  discarded: 2,
  waiting: 3,
  waiting_closed: 4,
  reopened: 5,
  started: 6,
  moved: 7,
  requested: 8,
  created: 9,
  field_changed: 10,
  update: 11,
  other: 12,
};

const time = (e: ActivityEvent) => Date.parse(e.entry.at);
const actorOf = (e: ActivityEvent) => e.entry.actor.handle;

function toMoment(events: ActivityEvent[]): Moment {
  const headline = events.reduce((best, e) => (RANK[e.entry.kind] < RANK[best.entry.kind] ? e : best));
  const updates = events.filter((e) => e.entry.kind === "update");
  const links = new Map<string, LinkChip>();
  for (const e of events) for (const l of e.links) if (!links.has(l.url)) links.set(l.url, l);
  return {
    kind: "moment",
    events,
    headline,
    update: updates[0]?.entry ?? null,
    earlierUpdates: Math.max(0, updates.length - 1),
    links: [...links.values()],
  };
}

/** Consecutive-in-time events of one person on one card, newest first. */
export function groupMoments(events: ActivityEvent[]): Moment[] {
  const groups: ActivityEvent[][] = [];
  const open = new Map<string, ActivityEvent[]>();
  for (const e of events) {
    const key = `${actorOf(e)} ${e.ref} ${e.entry.on}`;
    const group = open.get(key);
    const oldest = group?.[group.length - 1];
    if (group && oldest && time(oldest) - time(e) < MOMENT_GAP_MS) {
      group.push(e);
    } else {
      const fresh = [e];
      groups.push(fresh);
      open.set(key, fresh);
    }
  }
  return groups.map(toMoment);
}

/** A moment that only opened a card: no text, no link, nothing else changed. */
function isOpening(m: Moment): boolean {
  return (
    m.links.length === 0 &&
    m.update === null &&
    m.events.every((e) => e.entry.kind === "created" || e.entry.kind === "requested")
  );
}

/** Moments, with runs of card openings by one person folded into bursts. */
export function timelineItems(events: ActivityEvent[]): TimelineItem[] {
  const items: TimelineItem[] = [];
  let run: Moment[] = [];
  const flush = () => {
    if (run.length >= BURST_MIN) items.push({ kind: "burst", moments: run });
    else items.push(...run);
    run = [];
  };
  for (const m of groupMoments(events)) {
    const prev = run[run.length - 1];
    const joins =
      prev &&
      isOpening(m) &&
      actorOf(prev.headline) === actorOf(m.headline) &&
      time(prev.events[prev.events.length - 1]) - time(m.events[0]) < BURST_GAP_MS;
    if (!joins) flush();
    if (isOpening(m)) run.push(m);
    else items.push(m);
  }
  flush();
  return items;
}

/**
 * Outcome family of a tag (DESIGN.md "Outcome families"): the only thing color means. done
 * (Concluiu, Feito), doing (Começou, Reabriu, "→ Fazendo"), wait (Em espera, Saiu da espera), req
 * (Pedido → pessoa), neutral (Registro, Novo card, Editou, Descartou, other status moves).
 */
export type Family = "done" | "doing" | "wait" | "req" | "neutral";
export const FAMILIES: readonly Family[] = ["done", "doing", "wait", "req", "neutral"];

/** Icon of a tag: one per kind of event, so the tag reads without its color. */
export type TagIcon = "done" | "doing" | "wait" | "request" | "update" | "created" | "edited" | "moved" | "discarded";

/** The tag that opens every moment: family (color), icon, word, and for a request who it went to. */
export type MomentTag = { family: Family; icon: TagIcon; label: string; to?: Person };

const MOVE_TAG: Partial<Record<Status, "doing" | "wait" | "done">> = { doing: "doing", waiting: "wait", done: "done" };

/** The moment's tag, its word in the language of `w`. */
export function momentTag(e: FeedCardEvent, w: FeedWords): MomentTag {
  const tag = (family: Family, icon: TagIcon, label: string): MomentTag => ({ family, icon, label });
  switch (e.kind) {
    case "done":
      return tag("done", "done", w.tag.done);
    case "recorded_done":
      return tag("done", "done", w.tag.recordedDone);
    case "discarded":
      return tag("neutral", "discarded", w.tag.discarded);
    case "waiting":
      return tag("wait", "wait", w.tag.waiting);
    case "waiting_closed":
      return tag("wait", "wait", w.tag.waitingClosed);
    case "reopened":
      return tag("doing", "doing", w.tag.reopened);
    case "started":
      return tag("doing", "doing", w.tag.started);
    case "moved": {
      if (!e.to) return tag("neutral", "edited", w.tag.edited);
      const family = MOVE_TAG[e.to];
      return family ? tag(family, family, `→ ${w.status[e.to]}`) : tag("neutral", "moved", `→ ${w.status[e.to]}`);
    }
    case "requested":
      return { family: "req", icon: "request", label: w.tag.request, to: e.to };
    case "update":
      return tag("neutral", "update", w.tag.update);
    case "created":
      return tag("neutral", "created", w.tag.created);
    default:
      return tag("neutral", "edited", w.tag.edited);
  }
}

/** The text a moment shows under its title: the latest update, else the headline's own detail. */
export function momentDetail(m: Moment, w: FeedWords): { kind: FeedCardEvent["kind"]; text: string } | null {
  const shown = m.update ?? m.headline.entry;
  const e = m.headline.entry;
  // "Começou" is the tag; its "Pronto quando" goes below when no update says more.
  const doneWhen = e.kind === "started" ? e.done_when : null;
  const text = w.eventDetail(shown) ?? (doneWhen ? w.doneWhenText(doneWhen.trim()) : null);
  return text ? { kind: shown.kind, text } : null;
}

/**
 * A moment addressed to the viewer: a request to them, or a detail that mentions their handle.
 * It gets the brand wash and edge (DESIGN.md: "you" is the only brand blue).
 */
export function isForViewer(m: Moment, viewer: string): boolean {
  const me = viewer.toLowerCase();
  const e = m.headline.entry;
  if (e.kind === "requested" && e.to.handle.toLowerCase() === me && e.actor.handle.toLowerCase() !== me) return true;
  // Mentions live in update text, which reads the same in every language.
  const detail = momentDetail(m, feedWords("pt"));
  return !!detail && detail.kind === "update" && parseMentions(detail.text).some((h) => h.toLowerCase() === me);
}

/** Moments of a list of timeline items, bursts unfolded. */
export function itemMoments(items: TimelineItem[]): Moment[] {
  return items.flatMap((i) => (i.kind === "burst" ? i.moments : [i]));
}

/** Moments per family, and how many requests went to the viewer (the day summary). */
export function familyCounts(moments: Moment[], viewer: string): Record<Family, number> & { reqForViewer: number } {
  const out = { done: 0, doing: 0, wait: 0, req: 0, neutral: 0, reqForViewer: 0 };
  const me = viewer.toLowerCase();
  for (const m of moments) {
    // Only the family counts here; it does not depend on the language.
    const tag = momentTag(m.headline.entry, feedWords("pt"));
    out[tag.family] += 1;
    if (tag.family === "req" && tag.to?.handle.toLowerCase() === me) out.reqForViewer += 1;
  }
  return out;
}
