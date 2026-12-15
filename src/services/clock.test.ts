/** The clock seam: `ctx.now` stamps every write; without it the system clock is used. */
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { card, cardEvent } from "@/db/schema";
import { createCard, setStatus } from "./cards";
import { nowOf } from "./context";
import { logUpdate } from "./events";
import { createWorld } from "./testing";

describe("ctx.now", () => {
  it("stamps cards and events with the injected instant, so history can be written in the past", async () => {
    const w = await createWorld();
    w.clock.set("2026-11-02T12:00:00.000Z");
    const ctx = w.ctx(w.users.member, "cursor");
    await createCard(ctx, { project: "solar", title: "Card antigo" });
    w.clock.set("2026-11-03T12:00:00.000Z");
    await logUpdate(ctx, { ref: "SOLAR-1", text: "andou" });
    await setStatus(ctx, { ref: "SOLAR-1", status: "doing", done_when: "pronto" });

    const events = await w.db.select().from(cardEvent).orderBy(cardEvent.createdAt);
    expect(events.map((e) => [e.type, e.createdAt.toISOString(), e.client])).toEqual([
      ["created", "2026-11-02T12:00:00.000Z", "cursor"],
      ["update", "2026-11-03T12:00:00.000Z", "cursor"],
      ["status_changed", "2026-11-03T12:00:00.001Z", "cursor"],
    ]);
    const [row] = await w.db.select().from(card).where(eq(card.number, 1));
    expect(row.createdAt.toISOString()).toBe("2026-11-02T12:00:00.000Z");
    expect(row.startedAt?.toISOString()).toBe("2026-11-03T12:00:00.000Z");
  });

  it("defaults to the system clock", async () => {
    const w = await createWorld();
    const before = Date.now();
    const t = nowOf({ db: w.db, actor: { userId: w.users.member, organizationId: w.orgId, client: "web" } });
    expect(t.getTime()).toBeGreaterThanOrEqual(before);
    expect(t.getTime()).toBeLessThanOrEqual(Date.now());
  });
});
