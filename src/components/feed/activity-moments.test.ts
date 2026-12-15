import { describe, expect, it } from "vitest";
import type { ActivityEvent, FeedCardEvent } from "@/contracts";
import { familyCounts, groupMoments, isForViewer, momentTag as tagIn, timelineItems } from "./activity-moments";
import { feedWords } from "./words";

const momentTag = (e: FeedCardEvent) => tagIn(e, feedWords("pt"));

const person = (handle: string) => ({ handle, name: handle, avatar_url: null });
let seq = 0;

/** An event at `hh:mm` on 2026-11-16 (UTC), newest-first lists are built by the tests. */
function ev(
  actor: string,
  ref: string,
  hm: string,
  entry: Partial<FeedCardEvent> & { kind: FeedCardEvent["kind"] },
  links: ActivityEvent["links"] = [],
): ActivityEvent {
  const id = `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
  return {
    id,
    type: "update",
    group: "update",
    ref,
    card_title: ref,
    card_status: "todo",
    card_owner: null,
    project: { slug: "birch", name: "Birch", icon_url: null },
    workstream: null,
    links,
    entry: {
      id,
      at: `2026-11-16T${hm}:00.000Z`,
      on: "2026-11-16",
      actor: person(actor),
      client: "claude-code",
      ...entry,
    } as FeedCardEvent,
  } as ActivityEvent;
}

describe("groupMoments", () => {
  it("folds one person's events on one card into a moment phrased by the most telling event", () => {
    const events = [
      ev("biel", "SOLAR-1", "14:50", { kind: "update", text: "segundo", link: null }),
      ev("biel", "SOLAR-1", "14:40", { kind: "moved", from: "todo", to: "doing" }),
      ev("biel", "SOLAR-1", "14:30", { kind: "update", text: "primeiro", link: null }),
    ];
    const [m, ...rest] = groupMoments(events);
    expect(rest).toHaveLength(0);
    expect(m.headline.entry.kind).toBe("moved");
    expect(m.update && m.update.kind === "update" ? m.update.text : null).toBe("segundo");
    expect(m.earlierUpdates).toBe(1);
  });

  it("splits by person, card and a gap of 30 minutes or more", () => {
    const events = [
      ev("biel", "SOLAR-1", "15:20", { kind: "update", text: "c", link: null }),
      ev("biel", "SOLAR-1", "14:50", { kind: "update", text: "b", link: null }),
      ev("vito", "SOLAR-1", "14:45", { kind: "update", text: "v", link: null }),
      ev("biel", "SOLAR-2", "14:44", { kind: "update", text: "x", link: null }),
    ];
    expect(groupMoments(events).map((m) => m.events.length)).toEqual([1, 1, 1, 1]);
  });

  it("keeps the order of the newest event of each moment and merges links once", () => {
    const link = { url: "https://x.dev/a", kind: "other", label: "x.dev", evidence: false } as unknown as ActivityEvent["links"][number];
    const events = [
      ev("biel", "SOLAR-1", "14:50", { kind: "update", text: "b", link: null }, [link]),
      ev("vito", "SOLAR-2", "14:45", { kind: "done", evidence: null, size: null }),
      ev("biel", "SOLAR-1", "14:40", { kind: "update", text: "a", link: null }, [link]),
    ];
    const moments = groupMoments(events);
    expect(moments.map((m) => m.headline.ref)).toEqual(["SOLAR-1", "SOLAR-2"]);
    expect(moments[0].links).toHaveLength(1);
  });
});

describe("timelineItems", () => {
  it("folds three or more cards opened back to back by one person into a burst", () => {
    const events = [
      ev("biel", "BIRCH-4", "16:23", { kind: "created", status: "inbox" }),
      ev("biel", "BIRCH-3", "16:22", { kind: "requested", to: person("yan"), status: "todo" }),
      ev("biel", "BIRCH-2", "16:21", { kind: "created", status: "inbox" }),
      ev("biel", "BIRCH-1", "16:10", { kind: "update", text: "feito", link: null }),
    ];
    const items = timelineItems(events);
    expect(items.map((i) => i.kind)).toEqual(["burst", "moment"]);
    expect(items[0].kind === "burst" && items[0].moments.map((m) => m.headline.ref)).toEqual([
      "BIRCH-4",
      "BIRCH-3",
      "BIRCH-2",
    ]);
  });

  it("leaves two openings, other people's openings and openings with text as moments", () => {
    const twoOnly = [
      ev("biel", "BIRCH-2", "16:22", { kind: "created", status: "inbox" }),
      ev("biel", "BIRCH-1", "16:21", { kind: "created", status: "inbox" }),
    ];
    expect(timelineItems(twoOnly).map((i) => i.kind)).toEqual(["moment", "moment"]);

    const mixed = [
      ev("biel", "BIRCH-3", "16:23", { kind: "created", status: "inbox" }),
      ev("vito", "BIRCH-2", "16:22", { kind: "created", status: "inbox" }),
      ev("biel", "BIRCH-1", "16:21", { kind: "created", status: "inbox" }),
    ];
    expect(timelineItems(mixed).map((i) => i.kind)).toEqual(["moment", "moment", "moment"]);
  });

  it("breaks a burst at a gap of 20 minutes or more", () => {
    const events = [
      ev("biel", "BIRCH-6", "17:00", { kind: "created", status: "inbox" }),
      ev("biel", "BIRCH-5", "16:59", { kind: "created", status: "inbox" }),
      ev("biel", "BIRCH-4", "16:58", { kind: "created", status: "inbox" }),
      ev("biel", "BIRCH-3", "16:30", { kind: "created", status: "inbox" }),
      ev("biel", "BIRCH-2", "16:29", { kind: "created", status: "inbox" }),
      ev("biel", "BIRCH-1", "16:28", { kind: "created", status: "inbox" }),
    ];
    expect(timelineItems(events).map((i) => (i.kind === "burst" ? i.moments.length : 1))).toEqual([3, 3]);
  });
});

describe("momentTag", () => {
  const entry = (e: Partial<FeedCardEvent> & { kind: FeedCardEvent["kind"] }) => ev("biel", "SOLAR-1", "10:00", e).entry;

  it("tags each event with its outcome family", () => {
    expect(momentTag(entry({ kind: "done", evidence: null, size: null }))).toEqual({ family: "done", icon: "done", label: "Concluiu" });
    expect(momentTag(entry({ kind: "waiting", waiting_for: "x", recheck_on: null }))).toMatchObject({ family: "wait" });
    expect(momentTag(entry({ kind: "waiting_closed", to: "doing" }))).toMatchObject({ family: "wait", label: "Saiu da espera" });
    expect(momentTag(entry({ kind: "reopened", to: "todo" }))).toMatchObject({ family: "doing", label: "Reabriu" });
    expect(momentTag(entry({ kind: "started", from: "todo", done_when: null }))).toMatchObject({ family: "doing", label: "Começou" });
    expect(momentTag(entry({ kind: "moved", from: "todo", to: "doing" }))).toEqual({ family: "doing", icon: "doing", label: "→ Fazendo" });
    expect(momentTag(entry({ kind: "requested", to: person("yan"), status: "todo" }))).toMatchObject({ family: "req", to: { handle: "yan" } });
  });

  it("keeps updates, new cards, edits, discards and other moves neutral", () => {
    expect(momentTag(entry({ kind: "moved", from: "inbox", to: "todo" }))).toEqual({ family: "neutral", icon: "moved", label: "→ A fazer" });
    expect(momentTag(entry({ kind: "update", text: "x", link: null }))).toEqual({ family: "neutral", icon: "update", label: "Registro" });
    expect(momentTag(entry({ kind: "created", status: "inbox" }))).toMatchObject({ family: "neutral", label: "Novo card" });
    expect(momentTag(entry({ kind: "discarded", reason: null }))).toMatchObject({ family: "neutral", icon: "discarded" });
  });
});

describe("isForViewer and familyCounts", () => {
  it("marks a request to the viewer and an update that mentions them", () => {
    const [ask] = groupMoments([ev("vito", "SOLAR-2", "10:00", { kind: "requested", to: person("ralf"), status: "todo" })]);
    const [mention] = groupMoments([ev("biel", "SOLAR-3", "10:00", { kind: "update", text: "valeu @Ralf.", link: null })]);
    const [other] = groupMoments([ev("biel", "SOLAR-4", "10:00", { kind: "update", text: "falei com @yan", link: null })]);
    expect(isForViewer(ask, "ralf")).toBe(true);
    expect(isForViewer(mention, "ralf")).toBe(true);
    expect(isForViewer(other, "ralf")).toBe(false);
  });

  it("counts moments per family and the requests to the viewer", () => {
    const moments = groupMoments([
      ev("vito", "SOLAR-2", "10:00", { kind: "requested", to: person("ralf"), status: "todo" }),
      ev("vito", "SOLAR-3", "10:01", { kind: "requested", to: person("yan"), status: "todo" }),
      ev("biel", "SOLAR-4", "10:02", { kind: "done", evidence: null, size: null }),
      ev("biel", "SOLAR-5", "10:03", { kind: "update", text: "x", link: null }),
    ]);
    expect(familyCounts(moments, "ralf")).toEqual({ done: 1, doing: 0, wait: 0, req: 2, neutral: 1, reqForViewer: 1 });
  });
});

describe("momentTag in English", () => {
  it("words the tag in the viewer's language", () => {
    const en = feedWords("en");
    const e = { id: "e", at: "2026-11-11T19:48:00.000Z", on: "2026-11-11", actor: { handle: "a", name: "A", avatar_url: null }, client: "web" };
    expect(tagIn({ ...e, kind: "done", evidence: null, size: null }, en)).toEqual({ family: "done", icon: "done", label: "Finished" });
    expect(tagIn({ ...e, kind: "moved", from: "todo", to: "doing" }, en)).toMatchObject({ label: "→ Doing" });
  });
});
