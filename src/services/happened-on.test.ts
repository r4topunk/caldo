import { readFileSync } from "node:fs";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { cardEvent } from "@/db/schema";
import { getAttention } from "./attention";
import { getCardPage } from "./card-page";
import { createCard, getCard, setStatus } from "./cards";
import { checkIn, checkOut } from "./checkin";
import { endOfDay, eventDay, logUpdate, resolveHappenedOn } from "./events";
import { getFeed } from "./feed";
import { getMyDay } from "./person-day";
import { getFeedByProject } from "./project-feed";
import { createWorld, errorOf, type World } from "./testing";

const TZ = "America/Sao_Paulo";
// Friday 2026-11-13 10:00 in São Paulo.
const FRIDAY = "2026-11-13T13:00:00.000Z";

let w: World;
beforeEach(async () => {
  w = await createWorld();
  w.clock.set(FRIDAY);
});

const as = (who: keyof World["users"]) => w.ctx(w.users[who]);

async function doingCard(title = "Publicar landing") {
  return createCard(as("member"), { project: "solar", title, status: "doing", done_when: "No ar." });
}

describe("resolveHappenedOn", () => {
  const now = new Date(FRIDAY);

  it("is the recording instant without on, or with on today", () => {
    expect(resolveHappenedOn(undefined, TZ, now)).toEqual({ day: "2026-11-13", at: now });
    expect(resolveHappenedOn("2026-11-13", TZ, now)).toEqual({ day: "2026-11-13", at: now });
  });

  it("stands for the last instant of a past day in the organization timezone", () => {
    expect(resolveHappenedOn("2026-11-12", TZ, now)).toEqual({
      day: "2026-11-12",
      at: new Date("2026-11-13T02:59:59.999Z"),
    });
    expect(endOfDay("2026-10-20", TZ)).toEqual(new Date("2026-10-21T02:59:59.999Z"));
  });

  it("rejects a future day and a malformed one with invalid_value", () => {
    expect(() => resolveHappenedOn("2026-11-14", TZ, now)).toThrow(
      "on cannot be in the future (today is 2026-11-13).",
    );
    expect(() => resolveHappenedOn("2026-02-30", TZ, now)).toThrow(
      "Invalid on: 2026-02-30. Use the format YYYY-MM-DD.",
    );
    // 23:30 on the 13th locally is already the 14th in UTC: today is still the 13th.
    expect(() => resolveHappenedOn("2026-11-14", TZ, new Date("2026-11-14T02:30:00.000Z"))).toThrow(
      /future/,
    );
  });
});

describe("writes with on", () => {
  it("set_status done on a past day: done_at is the end of that day, the event keeps both dates", async () => {
    const c = await doingCard();
    const done = await setStatus(as("member"), {
      ref: c.ref,
      status: "done",
      evidence: "https://example.com/pr/1",
      size: "small",
      on: "2026-11-12",
    });
    expect(done.done_at).toBe("2026-11-13T02:59:59.999Z");

    const { events } = await getCard(as("member"), { ref: c.ref });
    const event = events.find((e) => e.type === "done");
    expect(event).toMatchObject({ happened_on: "2026-11-12" });
    expect(event?.created_at.slice(0, 10)).toBe("2026-11-13");
  });

  it("create_card done on a past day (the migration case): both events and done_at follow the day", async () => {
    const c = await createCard(as("member"), {
      project: "solar",
      title: "Migrar portal",
      status: "done",
      evidence: "Feito no portal antigo.",
      size: "medium",
      on: "2026-10-20",
    });
    expect(c.done_at).toBe("2026-10-21T02:59:59.999Z");
    expect(c.created_at).toBe(FRIDAY);
    const { events } = await getCard(as("member"), { ref: c.ref });
    expect(events.map((e) => [e.type, e.happened_on])).toEqual([
      ["done", "2026-10-20"],
      ["created", "2026-10-20"],
    ]);
  });

  it("create_card doing on a past day sets started_at to that day", async () => {
    const c = await createCard(as("member"), {
      project: "solar",
      title: "Revisar contrato",
      status: "doing",
      done_when: "Assinado.",
      on: "2026-11-11",
    });
    expect(c.started_at).toBe("2026-11-12T02:59:59.999Z");
  });

  it("discarding on a past day sets discarded_at to that day", async () => {
    const c = await doingCard();
    const out = await setStatus(as("member"), {
      ref: c.ref,
      status: "discarded",
      reason: "Cliente desistiu.",
      on: "2026-11-11",
    });
    expect(out.discarded_at).toBe("2026-11-12T02:59:59.999Z");
  });

  it("without on, events happen today and timestamps are now", async () => {
    const c = await doingCard();
    expect(c.started_at).toBe(FRIDAY);
    const update = await logUpdate(as("member"), { ref: c.ref, text: "Avancei." });
    expect(update.happened_on).toBe("2026-11-13");
  });

  it("rejects a future on without writing anything", async () => {
    const c = await doingCard();
    expect(
      await errorOf(() => logUpdate(as("member"), { ref: c.ref, text: "Amanhã.", on: "2026-11-14" })),
    ).toMatchObject({ code: "invalid_value", message: "on cannot be in the future (today is 2026-11-13)." });
    expect(
      await errorOf(() =>
        setStatus(as("member"), {
          ref: c.ref,
          status: "done",
          evidence: "x",
          size: "small",
          on: "2026-12-01",
        }),
      ),
    ).toMatchObject({ code: "invalid_value" });
    const { card, events } = await getCard(as("member"), { ref: c.ref });
    expect(card.status).toBe("doing");
    expect(events.map((e) => e.type)).toEqual(["created"]);
  });
});

describe("reads bucket by the day it happened", () => {
  let ref: string;
  beforeEach(async () => {
    w.clock.set("2026-11-12T13:00:00.000Z"); // Thursday
    ref = (await doingCard()).ref;
    w.clock.set(FRIDAY);
    await logUpdate(as("member"), { ref, text: "Terminei a revisão ontem.", on: "2026-11-12" });
  });

  it("project feed: the event is on Thursday, not Friday", async () => {
    const thursday = await getFeedByProject(as("member"), { date: "2026-11-12" });
    const events = thursday.projects[0].cards[0].events;
    expect(events.map((e) => [e.kind, e.on])).toEqual([
      ["update", "2026-11-12"],
      ["created", "2026-11-12"],
    ]);
    expect(events[0].at).toBe(FRIDAY); // still recorded on Friday
    expect((await getFeedByProject(as("member"))).projects).toEqual([]);
  });

  it("check-out of Friday leaves it out; check-out of Thursday has it", async () => {
    const friday = await checkOut(as("member"));
    expect(friday.projects).toEqual([]);
    expect(friday.doing_without_event_today.map((c) => c.ref)).toEqual([ref]);
    const thursday = await checkOut(as("member"), { day: "2026-11-12" });
    expect(thursday.projects[0].cards[0].events.map((e) => [e.type, e.happened_on])).toEqual([
      ["created", "2026-11-12"],
      ["update", "2026-11-12"],
    ]);
  });

  it("Meu dia does not count it as recorded today", async () => {
    expect((await getMyDay(as("member"))).recorded_today).toEqual([]);
  });

  it("card page groups it under Thursday, after Thursday's live events", async () => {
    await logUpdate(as("member"), { ref, text: "Hoje: deploy." });
    const page = await getCardPage(as("member"), { ref });
    expect(page.events.map((e) => [e.kind, e.on])).toEqual([
      ["update", "2026-11-13"],
      ["update", "2026-11-12"],
      ["created", "2026-11-12"],
    ]);
  });

  it("global feed orders by the day it happened and pages through it", async () => {
    await logUpdate(as("member"), { ref, text: "Hoje: deploy." });
    const first = await getFeed(as("member"), { limit: 2 });
    expect(first.events.map((e) => [e.type, e.happened_on])).toEqual([
      ["update", "2026-11-13"],
      ["update", "2026-11-12"],
    ]);
    const second = await getFeed(as("member"), { limit: 2, cursor: first.next_cursor as string });
    expect(second.events.map((e) => e.type)).toEqual(["created"]);
    expect(second.next_cursor).toBeNull();
  });

  it("check-in: the last day with my events is Thursday, which has no check-out", async () => {
    w.clock.set("2026-11-14T13:00:00.000Z"); // Saturday
    expect((await checkIn(as("member"))).yesterday_open).toBe(true);
    await checkOut(as("member"), { day: "2026-11-12" });
    expect((await checkIn(as("member"))).yesterday_open).toBe(false);
  });
});

describe("stale rule uses the day it happened", () => {
  it("an update told today about an old day does not refresh a doing card", async () => {
    w.clock.set("2026-11-02T13:00:00.000Z"); // Monday
    const c = await doingCard();
    w.clock.set(FRIDAY);
    await logUpdate(as("member"), { ref: c.ref, text: "Mexi nisso na terça.", on: "2026-11-03" });
    const stale = (await getAttention(as("member"))).items.filter((i) => i.kind === "stale");
    expect(stale.map((i) => i.ref)).toEqual([c.ref]);

    await logUpdate(as("member"), { ref: c.ref, text: "Hoje também." });
    expect((await getAttention(as("member"))).items.filter((i) => i.kind === "stale")).toEqual([]);
  });
});

describe("rows from before the column", () => {
  it("the migration backfills the day of created_at in the organization timezone", async () => {
    w.clock.set("2026-11-13T02:30:00.000Z"); // 23:30 on Thursday the 12th locally
    const c = await doingCard();
    await w.db.update(cardEvent).set({ happenedOn: null });

    const migration = readFileSync(join(process.cwd(), "src/db/migrations/0005_happened_on.sql"), "utf8");
    const backfill = migration.split("--> statement-breakpoint")[1];
    await w.db.execute(sql.raw(backfill));

    const [row] = await w.db.select().from(cardEvent);
    expect(row.happenedOn).toBe("2026-11-12");
    expect((await getCard(as("member"), { ref: c.ref })).events[0].happened_on).toBe("2026-11-12");
  });

  it("reads fall back to the day of created_at while happened_on is null", async () => {
    w.clock.set("2026-11-13T02:30:00.000Z");
    const c = await doingCard();
    await w.db.update(cardEvent).set({ happenedOn: null }).where(eq(cardEvent.organizationId, w.orgId));
    const [row] = await w.db.select().from(cardEvent);
    expect(eventDay(row, TZ)).toBe("2026-11-12");
    const thursday = await getFeedByProject(as("member"), { date: "2026-11-12" });
    expect(thursday.projects[0].cards.map((x) => x.ref)).toEqual([c.ref]);
  });
});
