import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { AttentionResponse } from "@/contracts";
import { getAttention } from "./attention";
import { createCard, setStatus } from "./cards";
import { logUpdate } from "./events";
import { createWorld, type World } from "./testing";

let w: World;
beforeEach(async () => {
  w = await createWorld(); // Tuesday 2026-11-10 10:00 in São Paulo, stale_days 3
});

const at = (iso: string) => w.clock.set(iso);
const as = (who: keyof World["users"]) => w.ctx(w.users[who]);

async function attention(who: keyof World["users"]) {
  const out = await getAttention(as(who));
  expect(AttentionResponse.parse(out)).toEqual(out);
  return out;
}

const TABLES = ["card", "card_event", "card_follow", "check_in", "subtask", "project", "\"user\""];

async function rowCounts(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of TABLES) {
    const res = await w.db.execute(sql.raw(`select count(*)::int as n from ${table}`));
    counts[table] = (res.rows[0] as { n: number }).n;
  }
  return counts;
}

/**
 * Wednesday 2026-11-04 (local): member and other start doing cards (stale by Tuesday the 10th).
 * Thursday 2026-11-05: waits that come due on the 9th. Then requests on the 10th.
 */
async function buildQueue() {
  at("2026-11-04T13:00:00.000Z");
  await createCard(as("other"), { project: "solar", title: "Parado do other", status: "doing", done_when: "x" }); // SOLAR-1
  at("2026-11-04T14:00:00.000Z");
  await createCard(as("member"), { project: "solar", title: "Parado meu", status: "doing", done_when: "x" }); // SOLAR-2
  at("2026-11-05T13:00:00.000Z");
  await createCard(as("other"), {
    project: "solar",
    title: "Espera do other",
    status: "waiting",
    waiting_for: "resposta do cliente",
    recheck_on: "2026-11-09",
  }); // SOLAR-3
  await createCard(as("member"), {
    project: "solar",
    title: "Espera minha",
    status: "waiting",
    waiting_for: "revisão do Google Play",
    recheck_on: "2026-11-10",
  }); // SOLAR-4
  await createCard(as("member"), {
    project: "solar",
    title: "Espera futura",
    status: "waiting",
    waiting_for: "x",
    recheck_on: "2026-11-20",
  }); // SOLAR-5
  at("2026-11-10T12:00:00.000Z");
  await createCard(as("other"), { project: "solar", title: "Pedido para o member", owner: "member" }); // SOLAR-6
  await createCard(as("lead"), { project: "solar", title: "Outro pedido", owner: "member", status: "todo" }); // SOLAR-7
  await createCard(as("other"), { project: "solar", title: "Pedido já tocado", owner: "member" }); // SOLAR-8
  await logUpdate(as("member"), { ref: "SOLAR-8", text: "vi" });
  await createCard(as("member"), { project: "solar", title: "Meu próprio", status: "todo" }); // SOLAR-9
  await createCard(as("groveOnly"), {
    project: "grove",
    title: "Espera do grove",
    status: "waiting",
    waiting_for: "x",
    recheck_on: "2026-11-10",
  }); // GROVE-1
  at("2026-11-10T13:00:00.000Z");
}

describe("getAttention", () => {
  it("orders my overdue waits, then requests to me, then my stale cards; other people's stay out", async () => {
    await buildQueue();
    const out = await attention("member");
    expect(out.day).toBe("2026-11-10");
    expect(out.items.map((i) => [i.kind, i.ref, i.mine])).toEqual([
      ["overdue_wait", "SOLAR-4", true],
      ["request", "SOLAR-6", true],
      ["request", "SOLAR-7", true],
      ["stale", "SOLAR-2", true],
    ]);
    expect(out.items[0]).toMatchObject({
      project: { slug: "solar", name: "SOLAR", icon_url: null },
      owner: { handle: "member" },
      waiting_for: "revisão do Google Play",
      recheck_on: "2026-11-10",
      days_overdue: 0,
    });
    expect(out.items[1]).toMatchObject({ from: { handle: "other" }, asked_at: "2026-11-10T12:00:00.000Z" });
    expect(out.items[3]).toMatchObject({ idle_business_days: 3, owner: { handle: "member" } });
    const other = await attention("other");
    expect(other.items.map((i) => [i.kind, i.ref])).toEqual([
      ["overdue_wait", "SOLAR-3"],
      ["stale", "SOLAR-1"],
    ]);
    expect(other.items[0]).toMatchObject({ days_overdue: 1, owner: { handle: "other" } });
  });

  it("never shows a card of a project the viewer cannot read", async () => {
    await buildQueue();
    const grove = await attention("groveOnly");
    expect(grove.items.map((i) => i.ref)).toEqual(["GROVE-1"]);
    expect((await attention("outsider")).items).toEqual([]);
    expect((await attention("admin")).items).toEqual([]); // reads everything, owns nothing
  });

  it("drops a stale card once it gets an event and a request once it leaves todo", async () => {
    await buildQueue();
    await logUpdate(as("member"), { ref: "SOLAR-2", text: "andou" });
    await setStatus(as("member"), { ref: "SOLAR-6", status: "doing", done_when: "pronto" });
    const out = await attention("member");
    expect(out.items.map((i) => i.ref)).not.toContain("SOLAR-2");
    expect(out.items.map((i) => i.ref)).not.toContain("SOLAR-6");
  });

  it("writes nothing", async () => {
    await buildQueue();
    const before = await rowCounts();
    await getAttention(as("member"));
    await getAttention(as("admin"));
    expect(await rowCounts()).toEqual(before);
  });
});
