import { beforeEach, describe, expect, it } from "vitest";
import { ActivityResponse, type ActivityQuery } from "@/contracts";
import { and, eq } from "drizzle-orm";
import { card, cardFollow, project, workstream } from "@/db/schema";
import { eventLinks, getActivity, likePattern, markActivitySeen, periodStart, splitWorkstreamValue, typeGroup } from "./activity";
import { createCard } from "./cards";
import { logUpdate } from "./events";
import { createWorld, errorOf, type World } from "./testing";
import { ensurePersonalProject } from "./users";

let w: World;
const as = (who: keyof World["users"]) => w.ctx(w.users[who]);
const at = (hhmm: string) => w.clock.set(`2026-11-10T${hhmm}:00.000Z`);

/**
 * Clock: Tuesday 2026-11-10 in São Paulo. Events (newest first):
 * SOLAR-3 quick record by member (URL evidence) · update on SOLAR-2 by other (URL in text) ·
 * update on SOLAR-1 by member (PR #258 link) · GROVE-1 created by groveOnly · SOLAR-2 asked by lead
 * of member (todo) · SOLAR-1 created by member (doing, frente Site). SOLAR-4 happened on 2026-10-20.
 * `other` has a personal card.
 */
beforeEach(async () => {
  w = await createWorld();
  await w.db.insert(workstream).values([
    { organizationId: w.orgId, projectId: w.projects.solar, slug: "site", name: "Site" },
    { organizationId: w.orgId, projectId: w.projects.solar, slug: "portal", name: "Portal" },
  ]);
  at("13:00");
  await createCard(as("member"), {
    project: "solar",
    workstream: "site",
    title: "Publicar landing",
    status: "doing",
    done_when: "Landing no ar",
  });
  at("13:05");
  await createCard(as("lead"), { project: "solar", title: "Revisar contrato", owner: "member", status: "todo" });
  at("13:10");
  await createCard(as("groveOnly"), { project: "grove", title: "Cunhar token" });
  at("13:15");
  await logUpdate(as("member"), {
    ref: "SOLAR-1",
    text: "Abri o PR",
    link: "https://github.com/solar-co/portal/pull/258",
  });
  at("13:20");
  await logUpdate(as("other"), { ref: "SOLAR-2", text: "Minuta em https://example.com/doc." });
  at("13:25");
  await createCard(as("member"), {
    project: "solar",
    title: "Corrigir rodapé",
    status: "done",
    evidence: "https://github.com/solar-co/site/pull/9",
    size: "small",
  });
  at("13:30");
  await createCard(as("member"), { project: "solar", title: "Arquivar antigo", on: "2026-10-20" });
  await ensurePersonalProject(w.db, { id: w.users.other, handle: "other" });
  await createCard(as("other"), { project: "other", title: "Segredo pessoal" });
});

const refs = (out: { events: { ref: string }[] }) => out.events.map((e) => e.ref);
const get = (who: keyof World["users"], input: ActivityQuery = {}) => getActivity(as(who), input);

describe("getActivity timeline", () => {
  it("leaves out events written by the portal import", async () => {
    at("13:40");
    await logUpdate(w.ctx(w.users.member, "migration"), { ref: "SOLAR-1", text: "Importado do portal" });
    const out = await get("member");
    expect(out.events.some((e) => e.entry.client === "migration")).toBe(false);
    expect(out.totals.period).toBe(5);
  });

  it("lists the period's readable events newest first, a quick record once", async () => {
    const out = await get("member");
    expect(ActivityResponse.parse(out)).toEqual(out);
    expect(refs(out)).toEqual(["SOLAR-3", "SOLAR-2", "SOLAR-1", "SOLAR-2", "SOLAR-1"]);
    expect(out.events.map((e) => e.entry.kind)).toEqual(["recorded_done", "update", "update", "requested", "created"]);
    expect(out.events[0]).toMatchObject({ group: "done", card_status: "done", card_title: "Corrigir rodapé" });
    expect(out.events[0].links).toMatchObject([{ url: "https://github.com/solar-co/site/pull/9", evidence: true }]);
    expect(out.events[1].links.map((l) => l.url)).toEqual(["https://example.com/doc"]);
    expect(out.events[4].workstream).toEqual({ slug: "site", name: "Site" });
    expect(out).toMatchObject({ period: "7d", from: "2026-11-04", to: "2026-11-10", totals: { period: 5, matching: 5 } });
    expect(out.next_cursor).toBeNull();
  });

  it("carries the card's current owner on each event, null for a card without one", async () => {
    await w.db
      .update(card)
      .set({ ownerId: null })
      .where(and(eq(card.projectId, w.projects.solar), eq(card.number, 1)));
    const out = await get("member");
    expect(ActivityResponse.parse(out)).toEqual(out);
    const owners = out.events.map((e) => [e.ref, e.card_owner?.handle ?? null]);
    expect(owners).toEqual([
      ["SOLAR-3", "member"],
      ["SOLAR-2", "member"],
      ["SOLAR-1", null],
      ["SOLAR-2", "member"],
      ["SOLAR-1", null],
    ]);
    expect(out.events[1].card_owner).toMatchObject({ handle: "member", name: "member" });
  });

  it("covers today, 7 or 30 days", async () => {
    expect((await get("member", { period: "today" })).totals.period).toBe(5);
    const month = await get("member", { period: "30d" });
    expect(month.from).toBe("2026-10-12");
    expect(month.totals.period).toBe(6);
    expect(refs(month).at(-1)).toBe("SOLAR-4");
  });

  it("never shows events of projects the viewer cannot read, nor someone else's personal project", async () => {
    expect(refs(await get("member"))).not.toContain("GROVE-1");
    expect((await get("admin")).totals.period).toBe(6);
    expect(refs(await get("admin"))).not.toContain("OTHER-1");
    expect(refs(await get("other"))).toContain("OTHER-1");
    expect((await get("outsider")).events).toEqual([]);

    const member = await get("member", { projects: ["other", "grove"] });
    expect(member.filters.projects).toEqual([]);
    expect(member.totals.matching).toBe(5);
    expect(member.facets.projects.map((p) => p.slug)).toEqual(["solar"]);
    expect(member.facets.people.map((p) => p.handle)).not.toContain("ghost");
  });

  it("drops unknown values instead of failing", async () => {
    const out = await get("admin", { projects: ["ghost"], people: ["ghost"], workstreams: ["solar.site", "bad"] });
    expect(out.filters).toMatchObject({ projects: [], people: [], workstreams: [] });
    expect(out.totals.matching).toBe(6);
  });
});

describe("getActivity filters", () => {
  it("filters by project, person, type and current status", async () => {
    expect(refs(await get("admin", { projects: ["grove"] }))).toEqual(["GROVE-1"]);
    expect(refs(await get("admin", { people: ["other"] }))).toEqual(["SOLAR-2"]);
    expect((await get("admin", { types: ["update"] })).events.map((e) => e.type)).toEqual(["update", "update"]);
    expect(refs(await get("admin", { types: ["created", "done"] }))).toEqual(["SOLAR-3", "GROVE-1", "SOLAR-2", "SOLAR-1"]);
    expect(refs(await get("admin", { statuses: ["todo"] }))).toEqual(["SOLAR-2", "SOLAR-2"]);
    expect(refs(await get("admin", { statuses: ["inbox", "done"] }))).toEqual(["SOLAR-3", "GROVE-1"]);
  });

  it("finds under a person the events that mention them, counted once each", async () => {
    const before = await get("member", { people: ["lead"] });
    at("13:40");
    await logUpdate(as("member"), { ref: "SOLAR-1", text: "@lead e @other, confiram" });
    const out = await get("member", { people: ["lead"] });
    expect(out.totals.matching).toBe(before.totals.matching + 1);
    expect(out.events[0]).toMatchObject({ ref: "SOLAR-1", entry: { actor: { handle: "member" } } });
    expect(out.facets.people.find((p) => p.handle === "lead")?.count).toBe(out.totals.matching);
    const both = await get("member", { people: ["lead", "other"] });
    expect(new Set(both.events.map((e) => e.id)).size).toBe(both.totals.matching);
  });

  it("filters by workstream only inside the selected projects", async () => {
    const site = await get("admin", { projects: ["solar"], workstreams: ["solar.site"] });
    expect(refs(site)).toEqual(["SOLAR-1", "SOLAR-1"]);
    expect(site.filters.workstreams).toEqual(["solar.site"]);
    expect(refs(await get("admin", { projects: ["solar"], workstreams: ["solar._"] }))).toEqual(["SOLAR-3", "SOLAR-2", "SOLAR-2"]);
    const both = await get("admin", { projects: ["SOLAR"], workstreams: ["SOLAR.site", "solar._"] });
    expect(both.totals.matching).toBe(5);
    // Without its project the workstream is not applied.
    const loose = await get("admin", { workstreams: ["solar.site"] });
    expect(loose.filters.workstreams).toEqual([]);
    expect(loose.facets.workstreams).toEqual([]);
    expect(site.facets.workstreams.map((o) => [o.value, o.count, o.selected])).toEqual([
      ["solar.site", 2, true],
      ["solar.portal", 0, false],
      ["solar._", 3, false],
    ]);
  });

  it("searches title, ref, text, link and evidence, every word", async () => {
    const search = async (q: string) => refs(await get("admin", { q }));
    expect(await search("landing")).toEqual(["SOLAR-1", "SOLAR-1"]);
    expect(await search("LANDING abri")).toEqual(["SOLAR-1"]);
    expect(await search("solar-2")).toEqual(["SOLAR-2", "SOLAR-2"]);
    expect(await search("minuta")).toEqual(["SOLAR-2"]);
    expect(await search("example.com")).toEqual(["SOLAR-2"]);
    expect(await search("#258")).toEqual(["SOLAR-1"]);
    expect(await search("site/pull/9")).toEqual(["SOLAR-3"]);
    expect(await search("grove")).toEqual(["GROVE-1"]);
    expect(await search("100%")).toEqual([]);
    expect((await get("admin", { q: "  " })).totals.matching).toBe(6);
  });

  it("counts each facet with the other filters but not its own", async () => {
    const out = await get("admin", { projects: ["solar"], types: ["update"] });
    expect(out.totals).toEqual({ period: 6, matching: 2 });
    const count = <T extends { count: number }>(list: T[], key: (x: T) => string) =>
      Object.fromEntries(list.map((x) => [key(x), x.count]));
    expect(count(out.facets.projects, (p) => p.slug)).toEqual({ solar: 2, grove: 0 });
    expect(out.facets.projects[0]).toMatchObject({ slug: "solar", selected: true });
    expect(count(out.facets.types, (t) => t.value)).toEqual({
      created: 2,
      update: 2,
      done: 1,
      status: 0,
      discarded: 0,
      other: 0,
    });
    expect(out.facets.types.map((t) => t.value).slice(0, 3)).toEqual(["update", "created", "done"]);
    expect(count(out.facets.people, (p) => p.handle)).toMatchObject({ member: 1, other: 1, lead: 0, groveonly: 0 });
    expect(count(out.facets.statuses, (s) => s.value)).toMatchObject({ doing: 1, todo: 1, done: 0 });
    expect(count(out.facets.views, (v) => v.value)).toEqual({ all: 2, mine: 0, following: 0, requests: 0, links: 2 });
  });
});

describe("getActivity views", () => {
  it("mine, following, requests and links", async () => {
    const member = await get("member");
    expect(Object.fromEntries(member.facets.views.map((v) => [v.value, v.count]))).toEqual({
      all: 5,
      mine: 5,
      following: 5,
      requests: 2,
      links: 3,
    });
    expect(refs(await get("member", { view: "requests" }))).toEqual(["SOLAR-2", "SOLAR-2"]);
    expect(refs(await get("member", { view: "links" }))).toEqual(["SOLAR-3", "SOLAR-2", "SOLAR-1"]);
    expect(refs(await get("lead", { view: "mine" }))).toEqual([]);
    expect(refs(await get("lead", { view: "requests" }))).toEqual([]);

    expect((await get("other", { view: "following", projects: ["solar"] })).events).toEqual([]);
    const [solar1] = await w.db.select({ id: card.id }).from(card).innerJoin(project, eq(card.projectId, project.id)).where(and(eq(card.number, 1), eq(project.slug, "solar")));
    await w.db.insert(cardFollow).values({ organizationId: w.orgId, cardId: solar1.id, userId: w.users.other });
    expect(refs(await get("other", { view: "following", projects: ["solar"] }))).toEqual(["SOLAR-1", "SOLAR-1"]);
  });
});

describe("getActivity pagination", () => {
  it("walks the cursor newest first without gaps or repeats", async () => {
    const all = await get("admin", { period: "30d" });
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await get("admin", { period: "30d", limit: 2, cursor });
      seen.push(...page.events.map((e) => e.id));
      cursor = page.next_cursor ?? undefined;
      pages += 1;
    } while (cursor);
    expect(pages).toBe(4);
    expect(seen).toEqual(all.events.map((e) => e.id));
    expect(new Set(seen).size).toBe(7);
    expect(await errorOf(() => get("admin", { cursor: "garbage" }))).toMatchObject({ code: "invalid_value" });
  });
});

describe("helpers", () => {
  it("groups event types", () => {
    expect(typeGroup("update")).toBe("update");
    expect(typeGroup("waiting_opened")).toBe("status");
    expect(typeGroup("triaged")).toBe("status");
    expect(typeGroup("done")).toBe("done");
    expect(typeGroup("field_changed")).toBe("other");
  });

  it("computes periods, workstream values and like patterns", () => {
    expect(periodStart("today", "2026-11-10")).toBe("2026-11-10");
    expect(periodStart("7d", "2026-11-10")).toBe("2026-11-04");
    expect(periodStart("30d", "2026-11-10")).toBe("2026-10-12");
    expect(splitWorkstreamValue("birch.site")).toEqual({ project: "birch", slug: "site" });
    expect(splitWorkstreamValue("my.handle._")).toEqual({ project: "my.handle", slug: "_" });
    expect(splitWorkstreamValue("birch")).toBeNull();
    expect(splitWorkstreamValue("birch.")).toBeNull();
    expect(likePattern("50%_a\\b")).toBe("%50\\%\\_a\\\\b%");
  });

  it("collects an event's links", () => {
    expect(
      eventLinks({
        type: "update",
        link: "https://github.com/a/b/pull/1",
        body: "ver https://github.com/a/b/pull/1 e https://x.dev/y.",
        data: null,
      }).map((l) => l.url),
    ).toEqual(["https://github.com/a/b/pull/1", "https://x.dev/y"]);
  });
});

describe("markActivitySeen", () => {
  it("starts null, moves forward only, never past now, per person", async () => {
    at("14:00");
    expect((await get("member")).seen_at).toBeNull();
    await markActivitySeen(as("member"), { at: "2026-11-10T13:20:00.000Z" });
    expect((await get("member")).seen_at).toBe("2026-11-10T13:20:00.000Z");
    await markActivitySeen(as("member"), { at: "2026-11-10T13:00:00.000Z" });
    expect((await get("member")).seen_at).toBe("2026-11-10T13:20:00.000Z");
    await markActivitySeen(as("member"), { at: "2026-11-11T09:00:00.000Z" });
    expect((await get("member")).seen_at).toBe("2026-11-10T14:00:00.000Z");
    expect((await get("lead")).seen_at).toBeNull();
  });
});
