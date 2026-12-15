import { beforeEach, describe, expect, it } from "vitest";
import { project as projectTable } from "@/db/schema";
import { ProjectFeedResponse, type ProjectFeedQuery } from "@/contracts";
import { createCard, setStatus } from "./cards";
import { logUpdate } from "./events";
import { getFeedByProject, mondayOf } from "./project-feed";
import { createWorld, errorOf, type World } from "./testing";
import { eq } from "drizzle-orm";

let w: World;
beforeEach(async () => {
  w = await createWorld(); // clock: Tuesday 2026-11-10 10:00 in São Paulo
});

const at = (iso: string) => w.clock.set(iso);
const as = (who: keyof World["users"]) => w.ctx(w.users[who]);

async function feed(who: keyof World["users"], input: ProjectFeedQuery = {}) {
  const out = await getFeedByProject(as(who), input);
  expect(ProjectFeedResponse.parse(out)).toEqual(out);
  return out;
}

const refs = (out: Awaited<ReturnType<typeof feed>>) =>
  out.projects.flatMap((p) => p.cards.map((c) => c.ref));

describe("getFeedByProject: access", () => {
  beforeEach(async () => {
    await createCard(as("member"), { project: "solar", title: "Card da solar" });
    at("2026-11-10T14:00:00.000Z");
    await createCard(as("groveOnly"), { project: "grove", title: "Card do grove" });
  });

  it("never shows a project the viewer cannot read", async () => {
    expect((await feed("member")).projects.map((p) => p.slug)).toEqual(["solar"]);
    expect((await feed("member")).filters.projects.map((p) => p.slug)).toEqual(["solar"]);
    expect((await feed("admin")).projects.map((p) => p.slug)).toEqual(["grove", "solar"]);
    const outsider = await feed("outsider");
    expect(outsider.projects).toEqual([]);
    expect(outsider.filters.projects).toEqual([]);
  });

  it("answers not_found when filtering by a project the viewer cannot read or an unknown person", async () => {
    expect(await errorOf(() => getFeedByProject(as("member"), { projects: ["grove"] }))).toMatchObject({
      code: "not_found",
    });
    expect(await errorOf(() => getFeedByProject(as("member"), { people: ["ghost"] }))).toMatchObject({
      code: "not_found",
    });
    expect(
      await errorOf(() => getFeedByProject(as("member"), { timezone: "Mars/Olympus" })),
    ).toMatchObject({ code: "invalid_value" });
  });

  it("exposes the project icon, the viewer and the people with name and avatar", async () => {
    await w.db
      .update(projectTable)
      .set({ iconUrl: "https://github.com/solar-co.png?size=80" })
      .where(eq(projectTable.id, w.projects.solar));
    const out = await feed("member");
    expect(out.projects[0]).toMatchObject({
      id: w.projects.solar,
      slug: "solar",
      name: "SOLAR",
      icon_url: "https://github.com/solar-co.png?size=80",
    });
    expect(out.viewer).toEqual({ handle: "member", name: "member", avatar_url: null });
    expect(out.filters.people.map((p) => p.handle)).toContain("groveonly");
  });
});

describe("getFeedByProject: period", () => {
  it("puts an event at 23:30 local in that local day, and computes today in the timezone", async () => {
    at("2026-11-11T02:30:00.000Z"); // 23:30 on Tuesday the 10th in São Paulo
    await createCard(as("member"), { project: "solar", title: "Tarde da noite" });

    const today = await feed("member"); // the clock is still on the 10th locally
    expect(today).toMatchObject({ period: "day", from: "2026-11-10", to: "2026-11-10" });
    expect(refs(today)).toEqual(["SOLAR-1"]);
    expect(refs(await feed("member", { date: "2026-11-11" }))).toEqual([]);

    const utc = await feed("member", { timezone: "UTC" });
    expect(utc).toMatchObject({ from: "2026-11-11", timezone: "UTC" });
    expect(refs(utc)).toEqual(["SOLAR-1"]);
  });

  it("week runs from Monday 00:00 local through the date", async () => {
    at("2026-11-09T02:59:00.000Z"); // Sunday 23:59 local
    await createCard(as("member"), { project: "solar", title: "Domingo" });
    at("2026-11-09T03:00:00.000Z"); // Monday 00:00 local
    await createCard(as("member"), { project: "solar", title: "Segunda" });
    at("2026-11-11T13:00:00.000Z"); // Wednesday
    await createCard(as("member"), { project: "solar", title: "Quarta" });

    const week = await feed("member", { period: "week", date: "2026-11-10" });
    expect(week).toMatchObject({ from: "2026-11-09", to: "2026-11-10" });
    expect(refs(week)).toEqual(["SOLAR-2"]);
    expect(refs(await feed("member", { period: "week" }))).toEqual(["SOLAR-3", "SOLAR-2"]);
    expect(mondayOf("2026-11-09")).toBe("2026-11-09");
    expect(mondayOf("2026-11-15")).toBe("2026-11-09");
  });
});

describe("getFeedByProject: grouping, ordering and filters", () => {
  beforeEach(async () => {
    at("2026-11-10T12:00:00.000Z");
    await createCard(as("member"), { project: "solar", title: "Card A" }); // SOLAR-1
    at("2026-11-10T12:10:00.000Z");
    await createCard(as("groveOnly"), { project: "grove", title: "Card G" }); // GROVE-1
    at("2026-11-10T12:20:00.000Z");
    await createCard(as("member"), { project: "solar", title: "Card B" }); // SOLAR-2
    at("2026-11-10T12:30:00.000Z");
    await logUpdate(as("other"), { ref: "SOLAR-1", text: "Andou" });
  });

  it("orders projects and cards by their latest event, events newest first", async () => {
    const out = await feed("admin");
    expect(out.projects.map((p) => p.slug)).toEqual(["solar", "grove"]);
    expect(out.projects[0].cards.map((c) => c.ref)).toEqual(["SOLAR-1", "SOLAR-2"]);
    const a = out.projects[0].cards[0];
    expect(a.events.map((e) => e.kind)).toEqual(["update", "created"]);
    expect(a).toMatchObject({
      latest_at: "2026-11-10T12:30:00.000Z",
      latest_by: { handle: "other" },
      latest_client: "claude-code",
      people: [{ handle: "other" }, { handle: "member" }],
    });
    expect(out.projects[0].latest_at).toBe("2026-11-10T12:30:00.000Z");
    expect(out.projects[0].people.map((p) => p.handle)).toEqual(["other", "member"]);
    expect(out.projects[0].summary).toMatchObject({ inbox: 2, doing: 0, request: 0 });
  });

  it("filters by projects and by people who wrote in the period, keeping every event of a match", async () => {
    expect(refs(await feed("admin", { projects: ["GROVE"] }))).toEqual(["GROVE-1"]);
    const byOther = await feed("admin", { people: ["other"] });
    expect(refs(byOther)).toEqual(["SOLAR-1"]);
    expect(byOther.projects[0].cards[0].events).toHaveLength(2);
    expect(refs(await feed("admin", { people: ["other", "groveonly"] }))).toEqual(["SOLAR-1", "GROVE-1"]);
    expect(refs(await feed("admin", { people: ["lead"] }))).toEqual([]);
  });
});

describe("getFeedByProject: what each row says", () => {
  it("picks the fact by status, flags requests and folds a quick record", async () => {
    const m = as("member");
    // SOLAR-1 waiting
    await createCard(m, { project: "solar", title: "Esperar o Google" });
    await setStatus(m, {
      ref: "SOLAR-1",
      status: "waiting",
      waiting_for: "revisão do Google Play",
      recheck_on: "2026-11-12",
    });
    // SOLAR-2 doing, the latest thing said is the start
    await createCard(m, { project: "solar", title: "Gravar a prévia" });
    await setStatus(m, { ref: "SOLAR-2", status: "doing", done_when: "a prévia está no Drive" });
    // SOLAR-3 doing, an update after the start
    await createCard(m, { project: "solar", title: "Testar no iPhone" });
    await setStatus(m, { ref: "SOLAR-3", status: "doing", done_when: "passa no iPhone" });
    await logUpdate(m, { ref: "SOLAR-3", text: "CI verde na branch" });
    // SOLAR-4 discarded
    await createCard(m, { project: "solar", title: "Montar uma loja" });
    await setStatus(m, { ref: "SOLAR-4", status: "discarded", reason: "Já existe a loja do grove.com" });
    // SOLAR-5 done with a link: bare done
    await createCard(m, {
      project: "solar",
      title: "Mostrar checkouts",
      status: "done",
      evidence: "https://github.com/solar-co/portal/pull/316",
      size: "small",
    });
    // SOLAR-6 done with a sentence as evidence
    await createCard(m, { project: "solar", title: "Fechar a planilha", status: "done", evidence: "Planilha enviada ao cliente", size: "small" });
    // SOLAR-7 request from other to member, with an update
    await createCard(as("other"), { project: "solar", title: "Revisar o texto", owner: "member", status: "todo" });
    await logUpdate(as("other"), { ref: "SOLAR-7", text: "Precisa sair hoje" });
    // SOLAR-8 todo of my own, no text
    await createCard(m, { project: "solar", title: "Algo a fazer", status: "todo" });
    // SOLAR-9 created straight into doing
    await createCard(m, { project: "solar", title: "Já começou", status: "doing", done_when: "a tela abre" });

    const out = await feed("member");
    const byRef = new Map(out.projects[0].cards.map((c) => [c.ref, c]));
    const card = (ref: string) => byRef.get(ref)!;

    expect(card("SOLAR-1").fact).toEqual({
      kind: "waiting",
      waiting_for: "revisão do Google Play",
      recheck_on: "2026-11-12",
    });
    expect(card("SOLAR-2").fact).toEqual({ kind: "done_when", text: "a prévia está no Drive" });
    expect(card("SOLAR-2").events[0]).toMatchObject({ kind: "started", from: "inbox", done_when: "a prévia está no Drive" });
    expect(card("SOLAR-3").fact).toEqual({ kind: "update", text: "CI verde na branch" });
    expect(card("SOLAR-4").fact).toEqual({ kind: "discarded", reason: "Já existe a loja do grove.com" });
    expect(card("SOLAR-5").fact).toBeNull();
    expect(card("SOLAR-5").events).toEqual([
      expect.objectContaining({
        kind: "recorded_done",
        evidence: "https://github.com/solar-co/portal/pull/316",
        size: "small",
      }),
    ]);
    expect(card("SOLAR-5").links).toEqual([
      {
        url: "https://github.com/solar-co/portal/pull/316",
        kind: "pull_request",
        label: "portal #316",
        evidence: true,
      },
    ]);
    expect(card("SOLAR-6").fact).toEqual({ kind: "evidence", text: "Planilha enviada ao cliente" });
    expect(card("SOLAR-7")).toMatchObject({
      status: "todo",
      outcome: "request",
      request: { from: { handle: "other" }, to: { handle: "member" } },
      fact: { kind: "update", text: "Precisa sair hoje" },
    });
    expect(card("SOLAR-7").events.at(-1)).toMatchObject({ kind: "requested", to: { handle: "member" }, status: "todo" });
    expect(card("SOLAR-8")).toMatchObject({ outcome: "todo", request: null, fact: null });
    expect(card("SOLAR-9").fact).toEqual({ kind: "done_when", text: "a tela abre" });

    expect(out.projects[0].summary).toEqual({
      waiting: 1,
      request: 1,
      doing: 3,
      todo: 1,
      done: 2,
      discarded: 1,
      inbox: 0,
    });
  });

  it("collects every link of the period once, newest first, flagging evidence", async () => {
    const m = as("member");
    const pr = "https://github.com/grove-dao/grove.com/pull/21";
    const issue = "https://github.com/grove-dao/grove.com/issues/22";
    await createCard(m, { project: "solar", title: "Mostrar as bounties", status: "doing", done_when: "a home mostra as bounties" });
    await logUpdate(m, { ref: "SOLAR-1", text: "A issue lista o que mostrar", link: issue });
    await logUpdate(m, { ref: "SOLAR-1", text: "O PR põe a equipe primeiro", link: pr });
    await logUpdate(m, { ref: "SOLAR-1", text: "Mesmo PR de novo", link: pr });
    await setStatus(m, { ref: "SOLAR-1", status: "done", evidence: pr, size: "medium" });

    const [row] = (await feed("member")).projects[0].cards;
    expect(row.links).toEqual([
      { url: pr, kind: "pull_request", label: "grove.com #21", evidence: true },
      { url: issue, kind: "issue", label: "grove.com #22", evidence: false },
    ]);
    expect(row.fact).toBeNull();
    expect(row.events.map((e) => e.kind)).toEqual(["done", "update", "update", "update", "created"]);
  });
});

describe("getFeedByProject: bounded queries", () => {
  it("runs the same number of queries for one card or many", async () => {
    const count = async () => {
      let n = 0;
      const client = w.db.$client;
      const original = client.query.bind(client);
      client.query = ((...args: Parameters<typeof original>) => {
        n += 1;
        return original(...args);
      }) as typeof client.query;
      try {
        await getFeedByProject(as("admin"), { people: ["member"] });
      } finally {
        client.query = original;
      }
      return n;
    };
    await createCard(as("member"), { project: "solar", title: "Um card" });
    const one = await count();
    for (let i = 0; i < 5; i++) {
      await createCard(as("member"), { project: "solar", title: `Card ${i}` });
      await logUpdate(as("member"), { ref: `SOLAR-${i + 2}`, text: "andou", link: "https://example.com/x" });
    }
    expect(await count()).toBe(one);
    expect(one).toBeLessThanOrEqual(6);
  });
});
