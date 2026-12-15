import { beforeEach, describe, expect, it } from "vitest";
import { FeedResponse } from "@/contracts";
import { createCard } from "./cards";
import { logUpdate } from "./events";
import { getFeed } from "./feed";
import { createWorld, errorOf, type World } from "./testing";

let w: World;
beforeEach(async () => {
  w = await createWorld();
  await createCard(w.ctx(w.users.member), { project: "solar", title: "Card da solar" });
  w.clock.set("2026-11-10T14:00:00.000Z");
  await createCard(w.ctx(w.users.groveOnly), { project: "grove", title: "Card do grove" });
  for (let i = 0; i < 5; i++) {
    w.clock.set(new Date(Date.UTC(2026, 10, 10, 15, i)).toISOString());
    await logUpdate(w.ctx(i % 2 ? w.users.other : w.users.member), {
      ref: "SOLAR-1",
      text: `update ${i}`,
    });
  }
});

describe("getFeed", () => {
  it("returns readable events newest first", async () => {
    const out = await getFeed(w.ctx(w.users.member));
    expect(FeedResponse.parse(out)).toEqual(out);
    expect(out.events.map((e) => e.body ?? e.type)).toEqual([
      "update 4",
      "update 3",
      "update 2",
      "update 1",
      "update 0",
      "created",
    ]);
    expect(out.events[0]).toMatchObject({ project: "solar", card_title: "Card da solar" });
    expect(out.next_cursor).toBeNull();

    const admin = await getFeed(w.ctx(w.users.admin));
    expect(admin.events).toHaveLength(7);
    expect((await getFeed(w.ctx(w.users.outsider))).events).toEqual([]);
  });

  it("filters by project and person", async () => {
    const grove = await getFeed(w.ctx(w.users.admin), { project: "grove" });
    expect(grove.events.map((e) => e.ref)).toEqual(["GROVE-1"]);
    const byOther = await getFeed(w.ctx(w.users.admin), { person: "other" });
    expect(byOther.events.map((e) => e.body)).toEqual(["update 3", "update 1"]);
    expect(await errorOf(() => getFeed(w.ctx(w.users.member), { project: "grove" })))
      .toMatchObject({ code: "not_found" });
    expect(await errorOf(() => getFeed(w.ctx(w.users.member), { person: "ghost" })))
      .toMatchObject({ code: "not_found" });
  });

  it("paginates with an opaque cursor without gaps or repeats", async () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await getFeed(w.ctx(w.users.admin), { limit: 3, cursor });
      seen.push(...page.events.map((e) => e.id));
      cursor = page.next_cursor ?? undefined;
      pages += 1;
    } while (cursor);
    expect(pages).toBe(3);
    expect(new Set(seen).size).toBe(7);
    const all = await getFeed(w.ctx(w.users.admin));
    expect(seen).toEqual(all.events.map((e) => e.id));
    expect(await errorOf(() => getFeed(w.ctx(w.users.admin), { cursor: "garbage" })))
      .toMatchObject({ code: "invalid_value" });
  });
});
