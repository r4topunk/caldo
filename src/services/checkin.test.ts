import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { card, cardFollow, checkIn as checkInTable, projectMember } from "@/db/schema";
import { CheckInOutput, CheckOutOutput } from "@/contracts";
import { createCard, setStatus } from "./cards";
import { checkIn, checkOut } from "./checkin";
import { dayStart } from "./context";
import { logUpdate } from "./events";
import { createWorld, type World } from "./testing";

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

const me = () => w.ctx(w.users.member);
const other = () => w.ctx(w.users.other);
const card$ = (title: string, extra: Record<string, unknown> = {}) => ({
  project: "solar",
  title,
  ...extra,
});

async function run() {
  const out = await checkIn(me());
  expect(CheckInOutput.parse(out)).toEqual(out);
  return out;
}

describe("checkIn", () => {
  it("records a check_in row and reports today in the org timezone", async () => {
    w.clock.set("2026-11-11T01:00:00.000Z"); // 22:00 on the 10th in São Paulo
    const out = await run();
    expect(out).toMatchObject({
      day: "2026-11-10",
      since: null,
      me: { handle: "member", display_name: "member" },
      yesterday_open: false,
    });
    const rows = await w.db.select().from(checkInTable);
    expect(rows).toMatchObject([{ userId: w.users.member, kind: "in", day: "2026-11-10" }]);
  });

  it("new_requests: cards I own created by others since my last check-in", async () => {
    await createCard(other(), card$("Revisar o contrato", { owner: "member" }));
    await createCard(me(), card$("Minha própria ideia"));
    await createCard(
      other(),
      card$("Registrar algo já feito", {
        owner: "member",
        status: "done",
        evidence: "ok",
        size: "small",
      }),
    );

    const first = await run();
    expect(first.new_requests.map((c) => c.ref)).toEqual(["SOLAR-1"]);
    expect(first.new_requests[0]).toMatchObject({ created_by: "other", requester: "other" });

    w.clock.set("2026-11-10T15:00:00.000Z");
    expect((await run()).new_requests).toEqual([]);

    w.clock.set("2026-11-10T16:00:00.000Z");
    await createCard(other(), card$("Responder o cliente", { owner: "member" }));
    w.clock.set("2026-11-10T17:00:00.000Z");
    const third = await run();
    expect(third.since).toBe("2026-11-10T15:00:00.000Z");
    expect(third.new_requests.map((c) => c.ref)).toEqual(["SOLAR-4"]);
  });

  it("followed_updates: other people's events on cards I follow, after the cursor", async () => {
    await createCard(me(), card$("Publicar o post"));
    await createCard(other(), card$("Card que não sigo"));
    w.clock.set("2026-11-10T13:30:00.000Z");
    await logUpdate(other(), { ref: "SOLAR-1", text: "antes do check-in" });

    // A card I follow in a project I cannot read stays hidden.
    const grove = await createCard(w.ctx(w.users.groveOnly), card$("Card do grove", { project: "grove" }));
    const [groveRow] = await w.db.select().from(card).where(eq(card.projectId, w.projects.grove));
    await w.db.insert(cardFollow).values({
      organizationId: w.orgId,
      cardId: groveRow.id,
      userId: w.users.member,
      reason: "manual",
    });

    w.clock.set("2026-11-10T14:00:00.000Z");
    const first = await run();
    expect(first.followed_updates.map((g) => g.ref)).toEqual(["SOLAR-1"]);
    expect(first.followed_updates[0].events.map((e) => e.body)).toEqual(["antes do check-in"]);

    w.clock.set("2026-11-10T15:00:00.000Z");
    await logUpdate(other(), { ref: "SOLAR-1", text: "depois 1" });
    await logUpdate(me(), { ref: "SOLAR-1", text: "meu" });
    await logUpdate(other(), { ref: "SOLAR-2", text: "não sigo" });
    await logUpdate(w.ctx(w.users.groveOnly), { ref: grove.ref, text: "sem acesso" });
    w.clock.set("2026-11-10T15:10:00.000Z");
    await logUpdate(other(), { ref: "SOLAR-1", text: "depois 2" });

    w.clock.set("2026-11-10T16:00:00.000Z");
    const second = await run();
    expect(second.followed_updates).toHaveLength(1);
    expect(second.followed_updates[0]).toMatchObject({ ref: "SOLAR-1", project: "solar" });
    expect(second.followed_updates[0].events.map((e) => e.body)).toEqual(["depois 1", "depois 2"]);
  });

  it("mine: my doing cards, then todo", async () => {
    await createCard(me(), card$("Card em todo", { status: "todo" }));
    await createCard(me(), card$("Card em doing", { status: "doing", done_when: "pronto" }));
    await createCard(me(), card$("Card na entrada"));
    await createCard(other(), card$("Card de outra pessoa", { status: "todo" }));
    const out = await run();
    expect(out.mine.map((c) => [c.ref, c.status])).toEqual([
      ["SOLAR-2", "doing"],
      ["SOLAR-1", "todo"],
    ]);
    expect(out.mine[0].done_when).toBe("pronto");
  });

  it("waiting_due: my waiting cards with recheck_on today or earlier", async () => {
    const waiting = (title: string, recheck_on: string) =>
      card$(title, { status: "waiting", waiting_for: "Resposta", recheck_on });
    await createCard(me(), waiting("Olhar hoje", "2026-11-10"));
    await createCard(me(), waiting("Olhar amanhã", "2026-11-11"));
    expect((await run()).waiting_due.map((c) => c.ref)).toEqual(["SOLAR-1"]);

    w.clock.set("2026-11-11T13:00:00.000Z");
    const next = await run();
    expect(next.waiting_due.map((c) => c.ref)).toEqual(["SOLAR-1", "SOLAR-2"]);
    expect(next.waiting_due[0]).toMatchObject({ waiting_for: "Resposta", recheck_on: "2026-11-10" });
  });

  it("stale: doing cards with no event for stale_days business days", async () => {
    w.clock.set("2026-11-09T13:00:00.000Z"); // Monday
    await createCard(me(), card$("Card parado", { status: "doing", done_when: "pronto" }));
    await createCard(me(), card$("Card ativo", { status: "doing", done_when: "pronto" }));

    w.clock.set("2026-11-12T13:00:00.000Z"); // Thursday: 2 business days idle
    await logUpdate(me(), { ref: "SOLAR-2", text: "andando" });
    expect((await run()).stale).toEqual([]);

    w.clock.set("2026-11-13T13:00:00.000Z"); // Friday: 3 business days idle
    const out = await run();
    expect(out.stale).toEqual([
      expect.objectContaining({
        ref: "SOLAR-1",
        idle_business_days: 3,
        last_event_at: "2026-11-09T13:00:00.000Z",
      }),
    ]);
  });

  it("yesterday_open: the last day with my events has no check-out", async () => {
    expect((await run()).yesterday_open).toBe(false);

    w.clock.set("2026-11-09T20:00:00.000Z");
    await createCard(me(), card$("Trabalho de segunda"));
    w.clock.set("2026-11-10T13:00:00.000Z");
    await logUpdate(me(), { ref: "SOLAR-1", text: "hoje não conta" });
    expect((await run()).yesterday_open).toBe(true);

    await checkOut(me(), { day: "2026-11-09" });
    expect((await run()).yesterday_open).toBe(false);
  });
});

describe("checkOut", () => {
  beforeEach(async () => {
    await w.db.insert(projectMember).values({
      organizationId: w.orgId,
      projectId: w.projects.grove,
      userId: w.users.member,
      role: "member",
    });
  });

  it("groups my events of the day by project and card, counts done by size", async () => {
    w.clock.set("2026-11-09T13:00:00.000Z"); // Monday
    await createCard(me(), card$("Doing parado", { status: "doing", done_when: "pronto" }));

    w.clock.set("2026-11-10T12:00:00.000Z");
    await createCard(me(), card$("Doing ativo", { status: "doing", done_when: "pronto" }));
    w.clock.set("2026-11-10T12:01:00.000Z");
    await createCard(me(), card$("Registro rápido", { status: "done", evidence: "ok", size: "small" }));
    w.clock.set("2026-11-10T12:02:00.000Z");
    await createCard(me(), card$("Card do grove", { project: "grove" }));
    w.clock.set("2026-11-10T12:03:00.000Z");
    await createCard(me(), card$("Fechar card médio"));
    await logUpdate(other(), { ref: "SOLAR-1", text: "evento de outra pessoa" });
    w.clock.set("2026-11-11T01:00:00.000Z"); // 22:00 on the 10th in São Paulo
    await setStatus(me(), { ref: "SOLAR-4", status: "done", evidence: "PR", size: "medium" });
    w.clock.set("2026-11-11T03:30:00.000Z"); // 00:30 on the 11th
    await logUpdate(me(), { ref: "SOLAR-2", text: "já é outro dia" });

    const out = await checkOut(me(), { day: "2026-11-10" });
    expect(CheckOutOutput.parse(out)).toEqual(out);
    expect(out.day).toBe("2026-11-10");
    expect(
      out.projects.map((p) => [p.project, p.cards.map((c) => [c.ref, c.events.map((e) => e.type)])]),
    ).toEqual([
      [
        "solar",
        [
          ["SOLAR-2", ["created"]],
          ["SOLAR-3", ["created", "done"]],
          ["SOLAR-4", ["created", "done"]],
        ],
      ],
      ["grove", [["GROVE-1", ["created"]]]],
    ]);
    expect(out.done_by_size).toEqual({ small: 1, medium: 1, large: 0 });
    // SOLAR-1 had only someone else's event that day, which still counts as an event.
    expect(out.doing_without_event_today).toEqual([]);

    const rows = await w.db.select().from(checkInTable);
    expect(rows).toMatchObject([{ kind: "out", day: "2026-11-10" }]);
  });

  it("lists doing cards with no event that day; defaults to today", async () => {
    w.clock.set("2026-11-09T13:00:00.000Z");
    await createCard(me(), card$("Doing parado", { status: "doing", done_when: "pronto" }));
    w.clock.set("2026-11-10T13:00:00.000Z");
    await createCard(me(), card$("Doing ativo", { status: "doing", done_when: "pronto" }));
    const out = await checkOut(me());
    expect(out.day).toBe("2026-11-10");
    expect(out.doing_without_event_today.map((c) => c.ref)).toEqual(["SOLAR-1"]);
    expect(out.doing_without_event_today[0].owner).toBe("member");
  });
});

describe("dayStart", () => {
  it("returns the first instant of a day in the timezone", () => {
    expect(dayStart("2026-11-10", "America/Sao_Paulo").toISOString()).toBe(
      "2026-11-10T03:00:00.000Z",
    );
    expect(dayStart("2026-11-10", "UTC").toISOString()).toBe("2026-11-10T00:00:00.000Z");
  });
});
