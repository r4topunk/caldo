import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { objective, objectiveEvent } from "@/db/schema";
import {
  CheckInOutput,
  ObjectivePageResponse,
  ProjectObjectivesResponse,
  ProjectPageResponse,
  ReviewObjectivesOutput,
  UpdateCardInput,
  UpdateObjectiveInput,
  parseInput,
} from "@/contracts";
import { createCard, getCard, searchCards, setStatus, updateCard } from "./cards";
import { getCardPage } from "./card-page";
import { checkIn } from "./checkin";
import { logUpdate } from "./events";
import {
  createObjective,
  getObjectivePage,
  listProjectObjectives,
  reviewObjectives,
  updateObjective,
} from "./objectives";
import { getMyDay } from "./person-day";
import { getProjectPage } from "./project-page";
import { createWorld, errorOf, type World } from "./testing";

let w: World;
beforeEach(async () => {
  w = await createWorld(); // Tuesday 2026-11-10 10:00 in São Paulo
});

const as = (who: keyof World["users"]) => w.ctx(w.users[who]);

const infra = {
  project: "solar",
  title: "Infra fora do cartão da Lia",
  measure: "Nenhuma cobrança da SOLAR no cartão pessoal da Lia",
  owner: "lead",
};

async function eventsOf(ref: string) {
  const parsed = /-O(\d+)$/.exec(ref)!;
  const [row] = await w.db.select().from(objective).where(eq(objective.number, Number(parsed[1])));
  return w.db
    .select()
    .from(objectiveEvent)
    .where(eq(objectiveEvent.objectiveId, row.id))
    .orderBy(objectiveEvent.createdAt);
}

describe("createObjective", () => {
  it("numbers per project from its own sequence and defaults to the calendar month", async () => {
    await createCard(as("member"), { project: "solar", title: "Card antes do objetivo" });
    const o1 = await createObjective(as("member"), infra);
    expect(o1).toMatchObject({
      ref: "SOLAR-O1",
      project: "solar",
      title: "Infra fora do cartão da Lia",
      owner: "lead",
      period_start: "2026-11-01",
      period_end: "2026-11-30",
      status: "active",
      outcome: null,
      created_by: "member",
      created_via: "claude-code",
    });
    const o2 = await createObjective(as("member"), { ...infra, title: "Stake 8k → 10k", period_start: "2026-12-01" });
    expect(o2).toMatchObject({ ref: "SOLAR-O2", period_start: "2026-12-01", period_end: "2026-12-31" });
    const g1 = await createObjective(as("groveOnly"), { ...infra, project: "grove", owner: "groveonly" });
    expect(g1.ref).toBe("GROVE-O1");
    // Cards keep their own numbering.
    expect((await createCard(as("member"), { project: "solar", title: "Card depois" })).ref).toBe("SOLAR-2");
  });

  it("uses the organization timezone for the default month", async () => {
    w.clock.set("2026-12-01T02:00:00.000Z"); // still 30/11 23:00 in São Paulo
    expect(await createObjective(as("member"), infra)).toMatchObject({
      period_start: "2026-11-01",
      period_end: "2026-11-30",
    });
  });

  it("records a created event with the snapshot", async () => {
    await createObjective(as("member"), infra);
    const events = await eventsOf("SOLAR-O1");
    expect(events.map((e) => [e.type, e.client])).toEqual([["created", "claude-code"]]);
    expect(events[0].data).toMatchObject({ title: infra.title, owner: "lead", period_end: "2026-11-30" });
  });

  it("requires an owner who can manage objectives and lists the eligible people", async () => {
    for (const who of ["outsider", "viewer"]) {
      const error = (await errorOf(() => createObjective(as("member"), { ...infra, owner: who }))) as {
        code: string;
        message: string;
      };
      expect(error.code).toBe("invalid_value");
      expect(error.message).toContain(`@${who} cannot be an owner in solar`);
      expect(error.message).toContain(
        "Valid people: admin (admin), lead (lead), member (member), other (other).",
      );
    }
    // The viewer cannot become the owner by an edit either; an org admin can.
    await createObjective(as("member"), infra);
    expect(await errorOf(() => updateObjective(as("member"), { ref: "SOLAR-O1", owner: "viewer" }))).toMatchObject({
      code: "invalid_value",
    });
    expect((await updateObjective(as("member"), { ref: "SOLAR-O1", owner: "admin" })).owner).toBe("admin");
    const unknown = await errorOf(() => createObjective(as("member"), { ...infra, owner: "ninguem" }));
    expect(unknown).toMatchObject({ code: "invalid_value" });
    expect((unknown as { message: string }).message).toContain("Person not found in owner: ninguem.");
  });

  it("rejects a bad title, an empty measure and an end before the start", async () => {
    expect(await errorOf(() => createObjective(as("member"), { ...infra, title: "ab" }))).toMatchObject({
      code: "invalid_value",
    });
    expect(await errorOf(() => createObjective(as("member"), { ...infra, measure: "   " }))).toMatchObject({
      code: "invalid_value",
    });
    expect(
      await errorOf(() =>
        createObjective(as("member"), { ...infra, period_start: "2026-11-20", period_end: "2026-11-10" }),
      ),
    ).toMatchObject({ code: "invalid_value" });
  });

  it("is forbidden for viewers (even owning a card) and not_found without access", async () => {
    await createCard(as("member"), { project: "solar", title: "Card do viewer", owner: "viewer", status: "todo" }).catch(
      () => undefined,
    );
    expect(await errorOf(() => createObjective(as("viewer"), infra))).toMatchObject({ code: "forbidden" });
    for (const who of ["outsider", "groveOnly"] as const) {
      expect(await errorOf(() => createObjective(as(who), infra))).toMatchObject({ code: "not_found" });
    }
  });

  it("lets leads and org admins create", async () => {
    expect((await createObjective(as("lead"), infra)).ref).toBe("SOLAR-O1");
    expect((await createObjective(as("admin"), infra)).ref).toBe("SOLAR-O2");
  });
});

describe("updateObjective", () => {
  it("edits title, measure, owner and period_end with one field_changed event per field", async () => {
    await createObjective(as("member"), infra);
    w.clock.set("2026-11-11T13:00:00.000Z");
    const out = await updateObjective(as("other"), {
      ref: "solar-o1",
      measure: "Zero cobranças no cartão da Lia",
      owner: "member",
      period_end: "2026-11-20",
      title: infra.title, // unchanged: no event
    });
    expect(out).toMatchObject({ owner: "member", period_end: "2026-11-20", measure: "Zero cobranças no cartão da Lia" });
    const events = await eventsOf("SOLAR-O1");
    expect(events.map((e) => e.type)).toEqual(["created", "field_changed", "field_changed", "field_changed"]);
    expect(events.slice(1).map((e) => e.data)).toEqual([
      { field: "measure", before: infra.measure, after: "Zero cobranças no cartão da Lia" },
      { field: "owner", before: "lead", after: "member" },
      { field: "period_end", before: "2026-11-30", after: "2026-11-20" },
    ]);
  });

  it("rejects a period_end before the start", async () => {
    await createObjective(as("member"), infra);
    expect(await errorOf(() => updateObjective(as("member"), { ref: "SOLAR-O1", period_end: "2026-10-31" }))).toMatchObject({
      code: "invalid_value",
    });
  });

  it("closes with the verdict, and a closed objective is final", async () => {
    await createObjective(as("member"), infra);
    w.clock.set("2026-11-30T13:00:00.000Z");
    const closed = await updateObjective(as("lead"), {
      ref: "SOLAR-O1",
      close: { outcome: "partial", note: "Falta Namecheap (SOLAR-57).", link: "https://example.com/ata" },
    });
    expect(closed).toMatchObject({
      status: "closed",
      outcome: "partial",
      close_note: "Falta Namecheap (SOLAR-57).",
      close_link: "https://example.com/ata",
      closed_by: "lead",
      closed_at: "2026-11-30T13:00:00.000Z",
    });
    const events = await eventsOf("SOLAR-O1");
    expect(events.map((e) => e.type)).toEqual(["created", "closed"]);
    expect(events[1].data).toEqual({ outcome: "partial", note: "Falta Namecheap (SOLAR-57).", link: "https://example.com/ata" });

    // No reopen, no edit, no second close.
    for (const input of [
      { ref: "SOLAR-O1", title: "Outro título" },
      { ref: "SOLAR-O1", close: { outcome: "met" as const, note: "Agora foi." } },
    ]) {
      const error = await errorOf(() => updateObjective(as("admin"), input));
      expect(error).toMatchObject({ code: "invalid_value" });
      expect((error as { message: string }).message).toContain("cannot be edited or reopened");
    }
  });

  it("does not close and edit in the same call", async () => {
    await createObjective(as("member"), infra);
    expect(
      await errorOf(() =>
        updateObjective(as("member"), { ref: "SOLAR-O1", title: "Novo", close: { outcome: "met", note: "Feito." } }),
      ),
    ).toMatchObject({ code: "invalid_value" });
  });

  it("asks for the verdict when close comes without outcome and note", () => {
    let error: unknown;
    try {
      parseInput(UpdateObjectiveInput, { ref: "SOLAR-O1", close: {} });
    } catch (e) {
      error = (e as { toJSON(): unknown }).toJSON();
    }
    expect(error).toMatchObject({ code: "missing_fields", missing: ["close.outcome", "close.note"] });
  });

  it("is forbidden for viewers and not_found for other projects' people and unknown refs", async () => {
    await createObjective(as("member"), infra);
    expect(await errorOf(() => updateObjective(as("viewer"), { ref: "SOLAR-O1", title: "Outro" }))).toMatchObject({
      code: "forbidden",
    });
    expect(await errorOf(() => updateObjective(as("groveOnly"), { ref: "SOLAR-O1", title: "Outro" }))).toMatchObject({
      code: "not_found",
    });
    expect(await errorOf(() => updateObjective(as("member"), { ref: "SOLAR-O9", title: "Outro" }))).toMatchObject({
      code: "not_found",
    });
  });
});

describe("cards and objectives", () => {
  it("links on create, shows the objective on get_card and search, and records the link", async () => {
    await createObjective(as("member"), infra);
    const created = await createCard(as("member"), {
      project: "solar",
      title: "Trocar cartão do Pinata",
      status: "todo",
      objective: "solar-o1",
    });
    expect(created.objective).toBe("SOLAR-O1");
    const got = await getCard(as("member"), { ref: created.ref });
    expect(got.objective).toEqual({
      ref: "SOLAR-O1",
      title: infra.title,
      measure: infra.measure,
      owner: "lead",
      period_end: "2026-11-30",
      status: "active",
      outcome: null,
    });
    expect(got.events[0].data).toEqual({ status: "todo", objective: "SOLAR-O1" });

    const search = await searchCards(as("viewer"), { project: "solar" });
    expect(search.objectives).toEqual([{ ref: "SOLAR-O1", title: infra.title, owner: "lead", period_end: "2026-11-30" }]);
    expect((await searchCards(as("member"), { query: "Pinata" })).objectives).toBeUndefined();
  });

  it("links and unlinks on update with field_changed {objective}", async () => {
    await createObjective(as("member"), infra);
    await createObjective(as("member"), { ...infra, title: "Stake 8k → 10k" });
    const c = await createCard(as("member"), { project: "solar", title: "Trocar cartão", status: "todo" });
    expect(c.objective).toBeNull();
    expect((await updateCard(as("member"), { ref: c.ref, objective: "SOLAR-O1" })).objective).toBe("SOLAR-O1");
    expect((await updateCard(as("member"), { ref: c.ref, objective: "SOLAR-O2" })).objective).toBe("SOLAR-O2");
    expect((await updateCard(as("member"), { ref: c.ref, objective: null })).objective).toBeNull();
    const events = [...(await getCard(as("member"), { ref: c.ref })).events].reverse();
    expect(events.filter((e) => e.type === "field_changed").map((e) => e.data)).toEqual([
      { field: "objective", before: null, after: "SOLAR-O1" },
      { field: "objective", before: "SOLAR-O1", after: "SOLAR-O2" },
      { field: "objective", before: "SOLAR-O2", after: null },
    ]);
  });

  it("rejects unknown, closed and other-project objectives listing the active ones", async () => {
    await createObjective(as("member"), infra);
    await createObjective(as("member"), { ...infra, title: "Pagamentos da SOLAR" });
    await updateObjective(as("member"), { ref: "SOLAR-O2", close: { outcome: "dropped", note: "Ficou para janeiro." } });
    await createObjective(as("admin"), { ...infra, project: "grove", owner: "groveonly" });
    const c = await createCard(as("member"), { project: "solar", title: "Trocar cartão", status: "todo" });

    const cases: [string, string][] = [
      ["SOLAR-O9", "Objective not found: SOLAR-O9."],
      ["SOLAR-O2", "Objective SOLAR-O2 is closed."],
      ["GROVE-O1", "does not belong to project SOLAR"],
    ];
    for (const [ref, text] of cases) {
      for (const write of [
        () => updateCard(as("member"), { ref: c.ref, objective: ref }),
        () => createCard(as("member"), { project: "solar", title: "Outro card", objective: ref }),
      ]) {
        const error = (await errorOf(write)) as { code: string; message: string };
        expect(error.code).toBe("invalid_value");
        expect(error.message).toContain(text);
        expect(error.message).toContain(`Active objectives of SOLAR: SOLAR-O1 (${infra.title}).`);
      }
    }
    // Nothing was written.
    expect((await getCard(as("member"), { ref: c.ref })).card.objective).toBeNull();
    expect((await searchCards(as("member"), { project: "solar" })).total).toBe(1);
  });

  it("accepts the short ref and a unique title (case and accents ignored), and lists the active ones otherwise", async () => {
    await createObjective(as("member"), infra);
    await createObjective(as("member"), { ...infra, title: "Pagamentos da SOLAR" });
    await createObjective(as("member"), { ...infra, title: "Fechado faz tempo" });
    await updateObjective(as("member"), { ref: "SOLAR-O3", close: { outcome: "dropped", note: "Saiu." } });
    const c = await createCard(as("member"), { project: "solar", title: "Trocar cartão", status: "todo", objective: "o2" });
    expect(c.objective).toBe("SOLAR-O2");
    expect((await updateCard(as("member"), { ref: c.ref, objective: "  INFRA fora do cartao da lia " })).objective).toBe(
      "SOLAR-O1",
    );
    const active = `Active objectives of SOLAR: SOLAR-O1 (${infra.title}), SOLAR-O2 (Pagamentos da SOLAR).`;
    const cases: [string, string][] = [
      ["O3", "Objective SOLAR-O3 is closed."],
      ["O9", "Objective not found: SOLAR-O9."],
      ["Fechado faz tempo", "Objective not found: Fechado faz tempo."],
      ["infra do cartão", "Objective not found: infra do cartão."],
    ];
    for (const [typed, text] of cases) {
      const error = (await errorOf(() => updateCard(as("member"), { ref: c.ref, objective: typed }))) as {
        code: string;
        message: string;
      };
      expect(error.code).toBe("invalid_value");
      expect(error.message).toContain(text);
      expect(error.message).toContain(active);
    }
    // The contract no longer rejects a value that is not ref-shaped.
    expect(parseInput(UpdateCardInput, { ref: c.ref, objective: "infra do cartão" })).toMatchObject({
      objective: "infra do cartão",
    });
  });

  it("an ambiguous title asks for the ref", async () => {
    await createObjective(as("member"), infra);
    await createObjective(as("member"), infra);
    const error = (await errorOf(() =>
      createCard(as("member"), { project: "solar", title: "Outro card", objective: infra.title }),
    )) as { code: string; message: string };
    expect(error).toMatchObject({ code: "invalid_value" });
    expect(error.message).toContain("More than one active objective");
  });

  it("says when the project has no active objectives", async () => {
    const error = (await errorOf(() =>
      createCard(as("member"), { project: "solar", title: "Outro card", objective: "SOLAR-O1" }),
    )) as { message: string };
    expect(error.message).toContain("SOLAR has no active objectives.");
  });

  it("linking needs edit rights on the card, like any field", async () => {
    await createObjective(as("member"), infra);
    const c = await createCard(as("lead"), { project: "solar", title: "Card do lead", status: "todo" });
    expect(await errorOf(() => updateCard(as("member"), { ref: c.ref, objective: "SOLAR-O1" }))).toMatchObject({
      code: "forbidden",
    });
  });

  it("keeps the link when the objective closes", async () => {
    await createObjective(as("member"), infra);
    const c = await createCard(as("member"), { project: "solar", title: "Trocar cartão", status: "todo", objective: "SOLAR-O1" });
    await updateObjective(as("lead"), { ref: "SOLAR-O1", close: { outcome: "met", note: "Tudo trocado." } });
    const got = await getCard(as("member"), { ref: c.ref });
    expect(got.card.objective).toBe("SOLAR-O1");
    expect(got.objective).toMatchObject({ status: "closed", outcome: "met" });
    // Another field can still change; unlinking is allowed, relinking a closed one is not.
    await updateCard(as("member"), { ref: c.ref, title: "Trocar cartões" });
    expect((await updateCard(as("member"), { ref: c.ref, objective: null })).objective).toBeNull();
  });
});

describe("reviewObjectives", () => {
  async function seed() {
    w.clock.set("2026-11-02T13:00:00.000Z");
    await createObjective(as("member"), infra); // O1
    await createObjective(as("member"), { ...infra, title: "Stake 8k → 10k", owner: "member" }); // O2
    const done = await createCard(as("member"), {
      project: "solar",
      title: "Trocar cartão do Pinata",
      status: "done",
      evidence: "https://example.com/pinata",
      size: "small",
      objective: "SOLAR-O1",
    }); // SOLAR-1
    const open = await createCard(as("member"), {
      project: "solar",
      title: "Trocar cartão Namecheap",
      status: "doing",
      done_when: "Namecheap no cartão da SOLAR",
      objective: "SOLAR-O1",
    }); // SOLAR-2
    const wait = await createCard(as("other"), {
      project: "solar",
      title: "Aguardar fatura",
      status: "waiting",
      waiting_for: "Fatura de novembro",
      recheck_on: "2026-11-05",
      objective: "SOLAR-O1",
    }); // SOLAR-3
    const loose = await createCard(as("other"), {
      project: "solar",
      title: "Post do release",
      status: "done",
      evidence: "Post publicado",
      size: "medium",
    }); // SOLAR-4
    w.clock.set("2026-10-20T13:00:00.000Z");
    const old = await createCard(as("other"), {
      project: "solar",
      title: "Card antigo",
      status: "done",
      evidence: "Feito em outubro",
      size: "large",
    }); // SOLAR-5, outside the window
    return { done, open, wait, loose, old };
  }

  it("reports per objective, the cards without objective and the stalled ones, read-only", async () => {
    const { done, open, wait, loose } = await seed();
    w.clock.set("2026-11-10T13:00:00.000Z");
    const before = await w.db.select().from(objective);
    const out = await reviewObjectives(as("viewer"), { project: "solar" });
    expect(ReviewObjectivesOutput.parse(out)).toEqual(out);
    expect(out).toMatchObject({ project: "solar", from: "2026-10-28", to: "2026-11-10", today: "2026-11-10" });

    const [o1, o2] = out.objectives;
    expect(o1.ref).toBe("SOLAR-O1");
    expect(o1.done).toEqual([
      expect.objectContaining({ ref: done.ref, owner: "member", size: "small", evidence: "https://example.com/pinata" }),
    ]);
    expect(o1.open.map((c) => [c.ref, c.status, c.stale, c.overdue])).toEqual([
      [wait.ref, "waiting", false, true],
      [open.ref, "doing", true, false],
    ]);
    expect(o1.counts).toEqual({ done: 1, open: 2, waiting: 1, stale: 1 });
    expect(o1.idle_days).toBe(8);
    expect(o1.stalled).toBe(true);

    expect(o2).toMatchObject({ ref: "SOLAR-O2", owner: "member", done: [], open: [], last_event_at: null, idle_days: 8 });
    expect(out.stalled).toEqual(["SOLAR-O1", "SOLAR-O2"]);
    expect(out.without_objective).toEqual({
      count: 1,
      cards: [expect.objectContaining({ ref: loose.ref, owner: "other", size: "medium" })],
    });

    // Read-only.
    expect(await w.db.select().from(objective)).toEqual(before);
  });

  it("takes a custom window and keeps a recent linked event from being stalled", async () => {
    const { open } = await seed();
    w.clock.set("2026-11-08T13:00:00.000Z");
    await logUpdate(as("member"), { ref: open.ref, text: "Pedi o cartão novo" });
    w.clock.set("2026-11-10T13:00:00.000Z");
    const out = await reviewObjectives(as("member"), { project: "solar", from: "2026-10-01", to: "2026-11-10" });
    expect(out.objectives[0]).toMatchObject({ ref: "SOLAR-O1", idle_days: 2, stalled: false });
    expect(out.stalled).toEqual(["SOLAR-O2"]);
    expect(out.without_objective.count).toBe(2);
  });

  it("includes objectives closed in the window and leaves out older closed ones", async () => {
    await seed();
    w.clock.set("2026-11-09T13:00:00.000Z");
    await updateObjective(as("member"), { ref: "SOLAR-O2", close: { outcome: "missed", note: "Stake parado em 8k." } });
    w.clock.set("2026-11-10T13:00:00.000Z");
    const out = await reviewObjectives(as("member"), { project: "solar" });
    expect(out.objectives.map((o) => [o.ref, o.status, o.stalled])).toEqual([
      ["SOLAR-O1", "active", true],
      ["SOLAR-O2", "closed", false],
    ]);
    expect(out.stalled).toEqual(["SOLAR-O1"]);
    // Active first even when a closed one has a lower number.
    await updateObjective(as("member"), { ref: "SOLAR-O1", close: { outcome: "met", note: "Feito." } });
    await createObjective(as("member"), { ...infra, title: "Terceiro objetivo" });
    const ordered = await reviewObjectives(as("member"), { project: "solar" });
    expect(ordered.objectives.map((o) => [o.ref, o.status])).toEqual([
      ["SOLAR-O3", "active"],
      ["SOLAR-O1", "closed"],
      ["SOLAR-O2", "closed"],
    ]);
    const later = await reviewObjectives(as("member"), { project: "solar", from: "2026-11-10" });
    expect(later.objectives.map((o) => o.ref)).toEqual(["SOLAR-O3", "SOLAR-O1"]);
  });

  it("rejects a window that ends before it starts, and needs read access", async () => {
    expect(
      await errorOf(() => reviewObjectives(as("member"), { project: "solar", from: "2026-11-10", to: "2026-11-01" })),
    ).toMatchObject({ code: "invalid_value" });
    expect(await errorOf(() => reviewObjectives(as("groveOnly"), { project: "solar" }))).toMatchObject({
      code: "not_found",
    });
  });
});

describe("check_in objectives_closing", () => {
  it("lists the actor's active objectives whose last day has come, in the org timezone", async () => {
    await createObjective(as("member"), { ...infra, owner: "member" }); // O1, ends 2026-11-30
    await createObjective(as("member"), { ...infra, title: "Outro objetivo", owner: "lead" }); // not mine
    await createObjective(as("member"), { ...infra, title: "Objetivo de dezembro", owner: "member", period_start: "2026-12-01" });
    await createCard(as("member"), { project: "solar", title: "Trocar cartão", status: "todo", objective: "SOLAR-O1" });

    // 30/11 02:00 UTC is still 29/11 in São Paulo: nothing closes yet.
    w.clock.set("2026-11-30T02:00:00.000Z");
    expect((await checkIn(as("member"))).objectives_closing).toEqual([]);

    // 01/12 02:00 UTC is 30/11 23:00 in São Paulo: O1 closes today.
    w.clock.set("2026-12-01T02:00:00.000Z");
    const out = await checkIn(as("member"));
    expect(CheckInOutput.parse(out)).toEqual(out);
    expect(out.objectives_closing).toEqual([
      {
        ref: "SOLAR-O1",
        project: "solar",
        title: infra.title,
        measure: infra.measure,
        period_start: "2026-11-01",
        period_end: "2026-11-30",
        done_count: 0,
        open_count: 1,
      },
    ]);
    expect(out.mine.map((c) => c.objective)).toEqual(["SOLAR-O1"]);
    expect((await checkIn(as("lead"))).objectives_closing.map((o) => o.ref)).toEqual(["SOLAR-O2"]);

    await updateObjective(as("member"), { ref: "SOLAR-O1", close: { outcome: "met", note: "Feito." } });
    expect((await checkIn(as("member"))).objectives_closing).toEqual([]);
  });
});

describe("web read models", () => {
  it("project page head: active objectives with counts, Sem objetivo and closed count; filter by objective", async () => {
    await createObjective(as("member"), infra);
    await createObjective(as("member"), { ...infra, title: "Pagamentos da SOLAR" });
    await updateObjective(as("member"), { ref: "SOLAR-O2", close: { outcome: "dropped", note: "Fica para janeiro." } });
    const linked = await createCard(as("member"), { project: "solar", title: "Trocar cartão", status: "todo", objective: "SOLAR-O1" });
    await createCard(as("member"), {
      project: "solar",
      title: "Pinata trocado",
      status: "done",
      evidence: "ok",
      size: "small",
      objective: "SOLAR-O1",
    });
    await createCard(as("member"), { project: "solar", title: "Solto aberto", status: "todo" });
    await createCard(as("member"), { project: "solar", title: "Solto feito", status: "done", evidence: "ok", size: "small" });

    const out = await getProjectPage(as("viewer"), { slug: "solar" });
    expect(ProjectPageResponse.parse(out)).toEqual(out);
    expect(out.objectives.active.map((o) => [o.ref, o.owner.handle, o.done_count, o.open_count, o.stalled, o.closing])).toEqual([
      ["SOLAR-O1", "lead", 1, 1, false, false],
    ]);
    expect(out.objectives.active[0].last_event_at).toMatch(/^2026-11-10T13:00:00/);
    expect(out.objectives.without_objective).toEqual({ open_count: 1, done_count: 1, from: "2026-10-28", to: "2026-11-10" });
    expect(out.objectives.closed_count).toBe(1);
    expect(out.objective_filter).toBeNull();

    const filtered = await getProjectPage(as("viewer"), { slug: "solar", objective: "O1" });
    expect(filtered.objective_filter).toBe("SOLAR-O1");
    if (filtered.tab !== "open") throw new Error("open tab");
    expect(filtered.groups.flatMap((g) => g.cards.map((c) => [c.ref, c.objective]))).toEqual([[linked.ref, "SOLAR-O1"]]);
    const none = await getProjectPage(as("viewer"), { slug: "solar", objective: "none", tab: "done" });
    if (none.tab !== "done") throw new Error("done tab");
    expect(none.groups.flatMap((g) => g.cards.map((c) => [c.title, c.objective]))).toEqual([["Solto feito", null]]);
    expect(await errorOf(() => getProjectPage(as("viewer"), { slug: "solar", objective: "SOLAR-O7" }))).toMatchObject({
      code: "not_found",
    });
  });

  it("card page carries the objective", async () => {
    await createObjective(as("member"), infra);
    const c = await createCard(as("member"), { project: "solar", title: "Trocar cartão", status: "todo", objective: "SOLAR-O1" });
    const page = await getCardPage(as("viewer"), { ref: c.ref });
    expect(page.objective).toMatchObject({ ref: "SOLAR-O1", title: infra.title, owner: { handle: "lead" }, open_count: 1 });
    const plain = await createCard(as("member"), { project: "solar", title: "Sem objetivo" });
    expect((await getCardPage(as("viewer"), { ref: plain.ref })).objective).toBeNull();
  });

  it("card page says whether the project has or had objectives (CALDO-41 UI)", async () => {
    const before = await createCard(as("member"), { project: "solar", title: "Antes dos objetivos" });
    expect((await getCardPage(as("viewer"), { ref: before.ref })).project_has_objectives).toBe(false);
    expect((await getCardPage(as("viewer"), { ref: before.ref })).project_has_active_objectives).toBe(false);
    await createObjective(as("member"), infra);
    expect(await getCardPage(as("viewer"), { ref: before.ref })).toMatchObject({
      project_has_objectives: true,
      project_has_active_objectives: true,
    });
    await updateObjective(as("member"), { ref: "SOLAR-O1", close: { outcome: "met", note: "Feito." } });
    expect(await getCardPage(as("viewer"), { ref: before.ref })).toMatchObject({
      project_has_objectives: true,
      project_has_active_objectives: false,
    });
  });

  it("project page objectives tab: closed objectives with their cards, latest closed first", async () => {
    await createObjective(as("member"), infra);
    await createObjective(as("member"), { ...infra, title: "Pagamentos da SOLAR" });
    const c = await createCard(as("member"), { project: "solar", title: "Trocar cartão", status: "todo", objective: "SOLAR-O2" });
    w.clock.set("2026-11-30T13:00:00.000Z");
    await updateObjective(as("lead"), { ref: "SOLAR-O2", close: { outcome: "partial", note: "Falta um." } });
    const page = await getProjectPage(as("viewer"), { slug: "solar", tab: "objectives" });
    expect(ProjectPageResponse.parse(page)).toEqual(page);
    if (page.tab !== "objectives") throw new Error("expected the objectives tab");
    expect(page.closed.map((o) => [o.ref, o.outcome, o.close_note])).toEqual([["SOLAR-O2", "partial", "Falta um."]]);
    expect(page.closed[0].cards.map((x) => x.ref)).toEqual([c.ref]);
    expect(page.objectives.closed_count).toBe(1);
  });

  it("Meu dia tags open cards with their objective ref", async () => {
    await createObjective(as("member"), infra);
    const linked = await createCard(as("member"), { project: "solar", title: "Ligado", status: "doing", done_when: "ok", objective: "SOLAR-O1" });
    const plain = await createCard(as("member"), { project: "solar", title: "Solto", status: "todo" });
    const day = await getMyDay(as("member"));
    const all = [...day.open.doing, ...day.open.waiting, ...day.open.todo];
    expect(all.find((x) => x.ref === linked.ref)?.objective).toBe("SOLAR-O1");
    expect(all.find((x) => x.ref === plain.ref)?.objective).toBeNull();
  });

  it("lists a project's objectives, active first then closed, with their cards", async () => {
    await createObjective(as("member"), infra);
    await createObjective(as("member"), { ...infra, title: "Pagamentos da SOLAR" });
    const c = await createCard(as("member"), { project: "solar", title: "Trocar cartão", status: "todo", objective: "SOLAR-O2" });
    await setStatus(as("member"), { ref: c.ref, status: "done", evidence: "ok", size: "medium" });
    w.clock.set("2026-11-30T13:00:00.000Z");
    await updateObjective(as("lead"), { ref: "SOLAR-O2", close: { outcome: "met", note: "Três projetos pagando." } });

    const all = await listProjectObjectives(as("viewer"), { slug: "solar" });
    expect(ProjectObjectivesResponse.parse(all)).toEqual(all);
    expect(all.objectives.map((o) => [o.ref, o.status, o.outcome])).toEqual([
      ["SOLAR-O1", "active", null],
      ["SOLAR-O2", "closed", "met"],
    ]);
    expect(all.objectives[1]).toMatchObject({
      close_note: "Três projetos pagando.",
      closed_by: { handle: "lead" },
      cards: [expect.objectContaining({ ref: c.ref, status: "done", size: "medium" })],
    });
    const closed = await listProjectObjectives(as("viewer"), { slug: "solar", status: "closed" });
    expect(closed.objectives.map((o) => o.ref)).toEqual(["SOLAR-O2"]);
    expect(await errorOf(() => listProjectObjectives(as("groveOnly"), { slug: "solar" }))).toMatchObject({
      code: "not_found",
    });
  });

  it("objective page: the objective, its cards and its history newest first", async () => {
    await createObjective(as("member"), infra);
    await updateObjective(as("member"), { ref: "SOLAR-O1", measure: "Zero cobranças" });
    await updateObjective(as("lead"), { ref: "SOLAR-O1", close: { outcome: "partial", note: "Falta um." } });
    const out = await getObjectivePage(as("viewer"), { ref: "solar-o1" });
    expect(ObjectivePageResponse.parse(out)).toEqual(out);
    expect(out.objective).toMatchObject({ ref: "SOLAR-O1", status: "closed", outcome: "partial", measure: "Zero cobranças" });
    expect(out.events.map((e) => [e.type, e.actor.handle])).toEqual([
      ["closed", "lead"],
      ["field_changed", "member"],
      ["created", "member"],
    ]);
    for (const who of ["groveOnly", "outsider"] as const) {
      expect(await errorOf(() => getObjectivePage(as(who), { ref: "SOLAR-O1" }))).toMatchObject({ code: "not_found" });
    }
  });
});
