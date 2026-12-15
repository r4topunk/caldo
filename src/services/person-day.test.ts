import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { PeopleResponse, PersonDayResponse } from "@/contracts";
import { cardFollow, projectMember } from "@/db/schema";
import { createCard } from "./cards";
import { checkIn, checkOut } from "./checkin";
import { findCardByRef } from "./context";
import { logUpdate } from "./events";
import { getMyDay, getPersonDay, listPeople } from "./person-day";
import { createWorld, errorOf, type World } from "./testing";

let w: World;
beforeEach(async () => {
  w = await createWorld(); // Tuesday 2026-11-10 10:00 in São Paulo, stale_days 3
});

const at = (iso: string) => w.clock.set(iso);
const as = (who: keyof World["users"]) => w.ctx(w.users[who]);

async function myDay(who: keyof World["users"]) {
  const out = await getMyDay(as(who));
  expect(PersonDayResponse.parse(out)).toEqual(out);
  return out;
}

async function dayOf(who: keyof World["users"], handle: string) {
  const out = await getPersonDay(as(who), { handle });
  expect(PersonDayResponse.parse(out)).toEqual(out);
  return out;
}

async function people(who: keyof World["users"]) {
  const out = await listPeople(as(who));
  expect(PeopleResponse.parse(out)).toEqual(out);
  return out;
}

async function rowCounts(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of ["card", "card_event", "card_follow", "check_in"]) {
    const res = await w.db.execute(sql.raw(`select count(*)::int as n from ${table}`));
    counts[table] = (res.rows[0] as { n: number }).n;
  }
  return counts;
}

/**
 * Wed 11-04: member starts SOLAR-1 (stale by Tue 11-10). Thu 11-05: member waits on SOLAR-2 (due
 * 11-09) and SOLAR-3 (due 11-20). Mon 11-09: member asks other for SOLAR-4 (member follows it).
 * Tue 11-10: lead asks member for SOLAR-5, member starts SOLAR-6, notes an idea SOLAR-7, logs on
 * SOLAR-6; other logs on SOLAR-4; groveOnly has GROVE-1.
 */
async function buildDay() {
  at("2026-11-04T13:00:00.000Z");
  await createCard(as("member"), { project: "solar", title: "Parado meu", status: "doing", done_when: "medido" }); // SOLAR-1
  at("2026-11-05T13:00:00.000Z");
  await createCard(as("member"), {
    project: "solar",
    title: "Espera vencida",
    status: "waiting",
    waiting_for: "resposta do cliente",
    recheck_on: "2026-11-09",
  }); // SOLAR-2
  await createCard(as("member"), {
    project: "solar",
    title: "Espera futura",
    status: "waiting",
    waiting_for: "aprovação",
    recheck_on: "2026-11-20",
  }); // SOLAR-3
  at("2026-11-09T13:00:00.000Z");
  await createCard(as("member"), { project: "solar", title: "Pedido ao other", owner: "other", status: "todo" }); // SOLAR-4
  at("2026-11-10T11:00:00.000Z"); // 08:00 local
  await createCard(as("lead"), { project: "solar", title: "Pedido do lead", owner: "member", status: "todo" }); // SOLAR-5
  at("2026-11-10T12:00:00.000Z"); // 09:00 local
  await createCard(as("member"), {
    project: "solar",
    title: "Fazendo agora",
    status: "doing",
    done_when: "o build abre",
  }); // SOLAR-6
  at("2026-11-10T12:10:00.000Z");
  await createCard(as("member"), { project: "solar", title: "Uma ideia" }); // SOLAR-7
  at("2026-11-10T12:30:00.000Z");
  await logUpdate(as("member"), { ref: "SOLAR-6", text: "build enviado" });
  await logUpdate(as("other"), { ref: "SOLAR-4", text: "comecei a olhar" });
  await createCard(as("groveOnly"), { project: "grove", title: "Do grove", status: "doing", done_when: "x" }); // GROVE-1
  at("2026-11-10T13:00:00.000Z");
}

describe("getMyDay", () => {
  it("groups the viewer's open cards into doing, waiting and todo", async () => {
    await buildDay();
    const out = await myDay("member");
    expect(out.day).toBe("2026-11-10");
    expect(out.is_viewer).toBe(true);
    expect(out.person.handle).toBe("member");

    expect(out.open.doing.map((c) => [c.ref, c.stale, c.idle_business_days])).toEqual([
      ["SOLAR-6", false, 0],
      ["SOLAR-1", true, 3],
    ]);
    expect(out.open.doing[0]).toMatchObject({
      done_when: "o build abre",
      latest_at: "2026-11-10T12:30:00.000Z",
      project: { slug: "solar" },
    });
    expect(out.open.waiting.map((c) => [c.ref, c.days_overdue, c.recheck_on])).toEqual([
      ["SOLAR-2", 1, "2026-11-09"],
      ["SOLAR-3", null, "2026-11-20"],
    ]);
    expect(out.open.waiting[0].waiting_for).toBe("resposta do cliente");
    expect(out.open.todo.map((c) => [c.ref, c.requester?.handle ?? null])).toEqual([
      ["SOLAR-5", "lead"],
      ["SOLAR-7", null],
    ]);
  });

  it("uses the viewer's attention queue", async () => {
    await buildDay();
    const out = await myDay("member");
    expect(out.attention.map((i) => [i.kind, i.ref])).toEqual([
      ["overdue_wait", "SOLAR-2"],
      ["request", "SOLAR-5"],
      ["stale", "SOLAR-1"],
    ]);
  });

  it("lists today's events by the person, newest first, and nothing from earlier days", async () => {
    await buildDay();
    const out = await myDay("member");
    expect(out.recorded_today.map((r) => [r.ref, r.event.kind])).toEqual([
      ["SOLAR-6", "update"],
      ["SOLAR-7", "created"],
      ["SOLAR-6", "created"],
    ]);
    expect(out.recorded_today[0]).toMatchObject({
      title: "Fazendo agora",
      event: { text: "build enviado", actor: { handle: "member" }, client: "claude-code" },
    });
  });

  it("shows followed cards it does not own with the latest event by someone else", async () => {
    await buildDay();
    // A follow on a card member cannot read stays hidden.
    const grove = await findCardByRef(as("groveOnly"), "GROVE-1");
    await w.db.insert(cardFollow).values({ organizationId: w.orgId, cardId: grove.card.id, userId: w.users.member });

    const out = await myDay("member");
    expect(out.following.map((f) => f.ref)).toEqual(["SOLAR-4"]);
    expect(out.following[0]).toMatchObject({
      owner: { handle: "other" },
      latest_by_other: { kind: "update", text: "comecei a olhar", actor: { handle: "other" } },
    });
  });

  it("reports the check-in state of today without recording one", async () => {
    await buildDay();
    const before = await rowCounts();
    expect((await myDay("member")).check).toEqual({ checked_in_at: null, checked_out_at: null });
    expect(await rowCounts()).toEqual(before);

    at("2026-11-10T12:12:00.000Z");
    await checkIn(as("member"));
    at("2026-11-10T13:00:00.000Z");
    expect((await myDay("member")).check).toEqual({
      checked_in_at: "2026-11-10T12:12:00.000Z",
      checked_out_at: null,
    });
    at("2026-11-10T21:00:00.000Z");
    await checkOut(as("member"));
    expect((await myDay("member")).check?.checked_out_at).toBe("2026-11-10T21:00:00.000Z");
  });
});

describe("getPersonDay", () => {
  it("gives another person's page without check-in state, with their own attention items", async () => {
    await buildDay();
    const out = await dayOf("lead", "Member");
    expect(out.is_viewer).toBe(false);
    expect(out.person.handle).toBe("member");
    expect(out.viewer.handle).toBe("lead");
    expect(out.check).toBeNull();
    expect(out.open.doing.map((c) => c.ref)).toEqual(["SOLAR-6", "SOLAR-1"]);
    expect(out.attention.map((i) => [i.kind, i.ref, i.mine])).toEqual([
      ["overdue_wait", "SOLAR-2", false],
      ["request", "SOLAR-5", false],
      ["stale", "SOLAR-1", false],
    ]);
    expect(out.recorded_today).toHaveLength(3);
  });

  it("gives the viewer's own page for their own handle", async () => {
    const out = await dayOf("member", "member");
    expect(out.is_viewer).toBe(true);
    expect(out.check).not.toBeNull();
  });

  it("is not_found for an unknown handle or a person with no shared project", async () => {
    await buildDay();
    expect(await errorOf(() => getPersonDay(as("member"), { handle: "ninguem" }))).toMatchObject({
      code: "not_found",
    });
    expect(await errorOf(() => getPersonDay(as("member"), { handle: "groveonly" }))).toMatchObject({
      code: "not_found",
    });
    expect(await errorOf(() => getPersonDay(as("outsider"), { handle: "member" }))).toMatchObject({
      code: "not_found",
    });
    expect(await errorOf(() => getPersonDay(as("member"), { handle: "outsider" }))).toMatchObject({
      code: "not_found",
    });
    // An org admin reads every project, so shares them all.
    expect((await dayOf("admin", "groveonly")).open.doing.map((c) => c.ref)).toEqual(["GROVE-1"]);
  });

  it("never shows cards of projects the viewer cannot read", async () => {
    await buildDay();
    await w.db
      .insert(projectMember)
      .values({ organizationId: w.orgId, projectId: w.projects.grove, userId: w.users.other, role: "member" });
    at("2026-11-10T12:40:00.000Z");
    await createCard(as("other"), { project: "grove", title: "Do other no grove", status: "doing", done_when: "x" });
    await createCard(as("other"), { project: "solar", title: "Do other no solar", status: "doing", done_when: "x" });
    at("2026-11-10T13:00:00.000Z");

    const seen = await dayOf("member", "other");
    expect(seen.open.doing.map((c) => c.ref)).toEqual(["SOLAR-8"]);
    expect(seen.recorded_today.map((r) => r.ref)).not.toContain("GROVE-2");

    const admin = await dayOf("admin", "other");
    expect(admin.open.doing.map((c) => c.ref).sort()).toEqual(["GROVE-2", "SOLAR-8"]);
  });
});

describe("listPeople", () => {
  it("lists the viewer first, then the people of shared projects by name, with work in progress", async () => {
    await buildDay();
    const out = await people("member");
    expect(out.people.map((p) => p.person.handle)).toEqual(["member", "lead", "other", "viewer"]);
    const me = out.people[0];
    expect(me.doing).toEqual([
      { ref: "SOLAR-6", title: "Fazendo agora" },
      { ref: "SOLAR-1", title: "Parado meu" },
    ]);
    expect(me.doing_count).toBe(2);
    expect(me.waiting_count).toBe(2);
    expect(me.projects.map((p) => p.slug)).toEqual(["solar"]);
    expect(out.people[2]).toMatchObject({ doing: [], doing_count: 0, waiting_count: 0 });
  });

  it("caps doing at two titles and hides cards the viewer cannot read", async () => {
    await buildDay();
    at("2026-11-10T12:50:00.000Z");
    await createCard(as("member"), { project: "solar", title: "Terceiro em andamento", status: "doing", done_when: "x" });
    const out = await people("member");
    expect(out.people[0].doing.map((d) => d.ref)).toEqual(["SOLAR-8", "SOLAR-6"]);
    expect(out.people[0].doing_count).toBe(3);

    const admin = await people("admin");
    expect(admin.people.map((p) => p.person.handle)).toEqual([
      "admin",
      "groveonly",
      "lead",
      "member",
      "other",
      "viewer",
    ]);
    expect(admin.people.find((p) => p.person.handle === "groveonly")?.doing.map((d) => d.ref)).toEqual(["GROVE-1"]);
  });

  it("gives a person with no project only themselves", async () => {
    const out = await people("outsider");
    expect(out.people.map((p) => p.person.handle)).toEqual(["outsider"]);
    expect(out.people[0].projects).toEqual([]);
  });
});
