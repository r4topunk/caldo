import { beforeEach, describe, expect, it } from "vitest";
import { PROJECT_DONE_WEEKS_MAX, ProjectPageResponse, type ProjectPageQuery } from "@/contracts";
import { createCard, setStatus } from "./cards";
import { getProjectPage } from "./project-page";
import { createWorld, errorOf, type World } from "./testing";

let w: World;
beforeEach(async () => {
  w = await createWorld(); // Tuesday 2026-11-10 10:00 in São Paulo
});

const as = (who: keyof World["users"]) => w.ctx(w.users[who]);

async function page(who: keyof World["users"], input: ProjectPageQuery) {
  const out = await getProjectPage(as(who), input);
  expect(ProjectPageResponse.parse(out)).toEqual(out);
  return out;
}

describe("getProjectPage access", () => {
  it("is not_found without access to the project, and for an unknown slug", async () => {
    for (const who of ["outsider", "groveOnly"] as const) {
      expect(await errorOf(() => getProjectPage(as(who), { slug: "solar" }))).toMatchObject({
        code: "not_found",
      });
    }
    expect(await errorOf(() => getProjectPage(as("member"), { slug: "nope" }))).toMatchObject({
      code: "not_found",
    });
  });

  it("matches the slug case-insensitively and lets viewers and org admins read", async () => {
    expect((await page("member", { slug: "SoLaR" })).project.slug).toBe("solar");
    expect((await page("viewer", { slug: "solar" })).project.slug).toBe("solar");
    expect((await page("admin", { slug: "GROVE" })).project.slug).toBe("grove");
  });
});

describe("getProjectPage head and open tab", () => {
  it("lists members by role with their open counts", async () => {
    await createCard(as("member"), { project: "solar", title: "Coisa do member", status: "todo" });
    const out = await page("member", { slug: "solar" });
    expect(out.members.map((m) => [m.person.handle, m.role, m.open_count])).toEqual([
      ["lead", "lead", 0],
      ["member", "member", 1],
      ["other", "member", 0],
      ["viewer", "viewer", 0],
    ]);
    expect(out.viewer.handle).toBe("member");
    expect(out.today).toBe("2026-11-10");
  });

  it("groups open cards by status with the most useful fact of each", async () => {
    await createCard(as("member"), {
      project: "solar",
      title: "Fazendo agora",
      status: "doing",
      done_when: "o build abre",
    });
    await createCard(as("member"), {
      project: "solar",
      title: "Espera vencida",
      status: "waiting",
      waiting_for: "resposta do cliente",
      recheck_on: "2026-11-10",
    });
    await createCard(as("member"), {
      project: "solar",
      title: "Espera futura",
      status: "waiting",
      waiting_for: "verificação",
      recheck_on: "2026-11-17",
    });
    await createCard(as("lead"), { project: "solar", title: "Pedido ao member", owner: "member", status: "todo" });
    await createCard(as("member"), { project: "solar", title: "Com prazo", status: "todo", due_on: "2026-11-20" });
    await createCard(as("member"), { project: "solar", title: "Na entrada" });
    await createCard(as("groveOnly"), { project: "grove", title: "De outro projeto" });

    const out = await page("member", { slug: "solar" });
    if (out.tab !== "open") throw new Error("expected the open tab");
    expect(out.open_count).toBe(6);
    expect(out.counts).toEqual({ doing: 1, waiting: 2, todo: 2, inbox: 1 });
    expect(out.overdue_count).toBe(1);
    expect(out.stale_count).toBe(0);
    expect(out.groups.map((g) => [g.status, g.cards.map((c) => c.title)])).toEqual([
      ["doing", ["Fazendo agora"]],
      ["waiting", ["Espera vencida", "Espera futura"]],
      ["todo", ["Com prazo", "Pedido ao member"]],
      ["inbox", ["Na entrada"]],
    ]);
    const byTitle = new Map(out.groups.flatMap((g) => g.cards).map((c) => [c.title, c]));
    expect(byTitle.get("Fazendo agora")).toMatchObject({ done_when: "o build abre", signal: { kind: "age" } });
    expect(byTitle.get("Espera vencida")).toMatchObject({
      waiting_for: "resposta do cliente",
      signal: { kind: "overdue", recheck_on: "2026-11-10", days: 0 },
    });
    expect(byTitle.get("Espera futura")?.signal).toEqual({ kind: "recheck", recheck_on: "2026-11-17" });
    expect(byTitle.get("Com prazo")?.signal).toEqual({ kind: "due", due_on: "2026-11-20" });
    expect(byTitle.get("Pedido ao member")?.signal).toMatchObject({ kind: "asked", by: { handle: "lead" } });
    expect(byTitle.get("Pedido ao member")?.owner?.handle).toBe("member");
    expect(byTitle.get("Na entrada")?.signal.kind).toBe("age");
  });

  it("flags stale doing cards and puts alerts first", async () => {
    await createCard(as("member"), { project: "solar", title: "Vai parar", status: "doing", done_when: "x" });
    w.clock.set("2026-11-16T13:00:00.000Z"); // next Monday: Wed, Thu, Fri in between
    await createCard(as("member"), { project: "solar", title: "Recente", status: "doing", done_when: "y" });

    const out = await page("member", { slug: "solar" });
    if (out.tab !== "open") throw new Error("expected the open tab");
    expect(out.stale_count).toBe(1);
    expect(out.groups[0].cards.map((c) => [c.title, c.signal.kind])).toEqual([
      ["Vai parar", "stale"],
      ["Recente", "age"],
    ]);
  });
});

describe("getProjectPage done tab", () => {
  async function doneCard(title: string, evidence: string, size: "small" | "medium" | "large" = "small") {
    await createCard(as("member"), { project: "solar", title, status: "done", evidence, size });
  }

  it("groups done cards by week, newest first, with evidence text or a link chip", async () => {
    w.clock.set("2026-10-20T13:00:00.000Z");
    await doneCard("Antigo", "Feito há tempo.");
    w.clock.set("2026-11-04T13:00:00.000Z");
    await doneCard("Semana passada", "https://github.com/solar-co/portal/pull/316", "medium");
    w.clock.set("2026-11-10T13:00:00.000Z");
    await doneCard("Hoje", "Ata publicada.");
    await createCard(as("member"), { project: "solar", title: "Ainda aberto", status: "todo" });

    const out = await page("member", { slug: "solar", tab: "done", weeks: 2 });
    if (out.tab !== "done") throw new Error("expected the done tab");
    expect(out.done_count).toBe(3);
    expect(out.done_this_week).toBe(1);
    expect(out.open_count).toBe(1);
    expect(out.weeks).toBe(2);
    expect(out.more).toBe(true);
    expect(out.groups.map((g) => [g.from, g.to, g.cards.map((c) => c.title)])).toEqual([
      ["2026-11-09", "2026-11-15", ["Hoje"]],
      ["2026-11-02", "2026-11-08", ["Semana passada"]],
    ]);
    expect(out.groups[0].cards[0]).toMatchObject({ evidence: "Ata publicada.", link: null, size: "small" });
    expect(out.groups[1].cards[0]).toMatchObject({
      evidence: null,
      size: "medium",
      link: { kind: "pull_request", evidence: true },
    });

    const all = await page("member", { slug: "solar", tab: "done", weeks: 8 });
    if (all.tab !== "done") throw new Error("expected the done tab");
    expect(all.more).toBe(false);
    expect(all.groups.map((g) => g.from)).toEqual(["2026-11-09", "2026-11-02", "2026-10-19"]);
  });

  it("offers no more weeks at the maximum window, even with older done cards", async () => {
    w.clock.set("2024-06-04T13:00:00.000Z");
    await doneCard("Muito antigo", "Feito há mais de dois anos.");
    w.clock.set("2026-11-10T13:00:00.000Z");
    const out = await page("member", { slug: "solar", tab: "done", weeks: PROJECT_DONE_WEEKS_MAX });
    if (out.tab !== "done") throw new Error("expected the done tab");
    expect(out.weeks).toBe(PROJECT_DONE_WEEKS_MAX);
    expect(out.more).toBe(false);
    const shorter = await page("member", { slug: "solar", tab: "done", weeks: PROJECT_DONE_WEEKS_MAX - 4 });
    expect(shorter.tab === "done" && shorter.more).toBe(true);
  });

  it("defaults to four weeks", async () => {
    const out = await page("member", { slug: "solar", tab: "done" });
    expect(out).toMatchObject({ tab: "done", weeks: 4, more: false, groups: [] });
  });

  it("counts a card reopened and closed again once", async () => {
    await doneCard("Fecha duas vezes", "Primeira.");
    await setStatus(as("member"), { ref: "SOLAR-1", status: "todo" });
    await setStatus(as("member"), { ref: "SOLAR-1", status: "done", evidence: "Segunda.", size: "small" });
    const out = await page("member", { slug: "solar", tab: "done" });
    if (out.tab !== "done") throw new Error("expected the done tab");
    expect(out.groups.flatMap((g) => g.cards).map((c) => c.evidence)).toEqual(["Segunda."]);
  });
});

describe("getProjectPage activity and people tabs", () => {
  it("shows the project's feed only, for the week by default", async () => {
    await createCard(as("member"), { project: "solar", title: "Mexeu no solar" });
    await createCard(as("groveOnly"), { project: "grove", title: "Mexeu no grove" });

    const out = await page("admin", { slug: "solar", tab: "activity" });
    if (out.tab !== "activity") throw new Error("expected the activity tab");
    expect(out.period).toBe("week");
    expect(out.from).toBe("2026-11-09");
    expect(out.feed?.slug).toBe("solar");
    expect(out.feed?.cards.map((c) => c.title)).toEqual(["Mexeu no solar"]);

    const day = await page("admin", { slug: "grove", tab: "activity", period: "day" });
    expect(day).toMatchObject({ tab: "activity", period: "day", from: "2026-11-10" });
  });

  it("returns null activity when nothing moved", async () => {
    const out = await page("member", { slug: "solar", tab: "activity" });
    expect(out).toMatchObject({ tab: "activity", feed: null });
  });

  it("people tab carries the members in the head", async () => {
    const out = await page("viewer", { slug: "solar", tab: "people" });
    expect(out.tab).toBe("people");
    expect(out.members).toHaveLength(4);
  });
});
