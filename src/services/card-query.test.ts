import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { card, orgMember, project, user } from "@/db/schema";
import { CARD_QUERY_PAGE_SIZE, CardQueryResponse, type CardQueryInput } from "@/contracts";
import { createCard, setStatus, updateCard } from "./cards";
import { staleCutoffDay } from "@/domain/open-card";
import { queryCards } from "./card-query";
import { logUpdate } from "./events";
import { createWorld, errorOf, type World } from "./testing";

let w: World;
beforeEach(async () => {
  w = await createWorld(); // clock: Tuesday 2026-11-10 10:00 in São Paulo
});

const at = (iso: string) => w.clock.set(iso);
const as = (who: keyof World["users"]) => w.ctx(w.users[who]);

async function query(who: keyof World["users"], input: CardQueryInput = {}) {
  const out = await queryCards(as(who), input);
  expect(CardQueryResponse.parse(out)).toEqual(out);
  return out;
}
const refs = (out: CardQueryResponse) => out.cards.map((c) => c.ref);

describe("staleCutoffDay", () => {
  it("is the latest day with staleDays business days strictly before today", () => {
    // Friday 2026-11-13, 3 days: Monday 11-09 leaves Tue, Wed, Thu in between.
    expect(staleCutoffDay("2026-11-13", 3)).toBe("2026-11-09");
    // Tuesday 2026-11-10, 3 days: Wed 11-04 leaves Thu, Fri, Mon.
    expect(staleCutoffDay("2026-11-10", 3)).toBe("2026-11-04");
  });
});

describe("queryCards", () => {
  it("keeps an archived project in the filter options while it is the applied filter", async () => {
    await w.db.update(project).set({ archivedAt: new Date() }).where(eq(project.id, w.projects.solar));
    const slugs = (out: CardQueryResponse) => out.filters.projects.map((p) => p.slug);
    expect(slugs(await query("member"))).not.toContain("solar");
    expect(slugs(await query("member", { project: "solar" }))).toContain("solar");
  });

  it("gives someone outside the organization no team directory and no cards", async () => {
    await createCard(as("member"), { project: "solar", title: "Card aberto um" });
    const [stranger] = await w.db
      .insert(user)
      .values({ organizationId: w.orgId, handle: "stranger", displayName: "Stranger" })
      .returning();
    const out = await queryCards(w.ctx(stranger.id), {});
    expect(out.filters.people).toEqual([]);
    expect(out.cards).toEqual([]);
    // A member still gets the directory.
    expect((await query("member")).filters.people.length).toBeGreaterThan(0);
    expect(await w.db.select().from(orgMember).where(eq(orgMember.userId, stranger.id))).toEqual([]);
  });

  it("lists open cards the viewer can read by default, latest activity first", async () => {
    await createCard(as("member"), { project: "solar", title: "Card aberto um", status: "todo" });
    await createCard(as("member"), {
      project: "solar",
      title: "Card feito",
      status: "done",
      evidence: "Publicado",
      size: "small",
    });
    await createCard(as("groveOnly"), { project: "grove", title: "Card do grove" });
    at("2026-11-10T14:00:00.000Z");
    await logUpdate(as("member"), { ref: "SOLAR-1", text: "Andou" });
    at("2026-11-10T15:00:00.000Z");
    await createCard(as("member"), { project: "solar", title: "Card aberto dois" });

    const out = await query("member");
    expect(refs(out)).toEqual(["SOLAR-3", "SOLAR-1"]);
    expect(out).toMatchObject({ total: 2, scope_total: 2, page: 1, pages: 1, today: "2026-11-10" });
    expect(out.cards[1]).toMatchObject({
      title: "Card aberto um",
      project: { slug: "solar", name: "SOLAR" },
      owner: { handle: "member" },
      status: "todo",
      last_event_at: "2026-11-10T14:00:00.000Z",
      stale_days: null,
      overdue_days: null,
    });
    expect(out.filters.projects.map((p) => p.slug)).toEqual(["solar"]);

    expect(refs(await query("member", { status: "done" }))).toEqual(["SOLAR-2"]);
    expect(refs(await query("member", { status: "all" }))).toHaveLength(3);
    expect(refs(await query("admin", { status: "all" }))).toHaveLength(4);
    expect((await query("admin")).filters.projects.map((p) => p.slug)).toEqual(["grove", "solar"]);
  });

  it("searches title, definition and ref, and counts against the status scope", async () => {
    await createCard(as("member"), { project: "solar", title: "Publicar o build", status: "todo" });
    await createCard(as("member"), {
      project: "solar",
      title: "Outra coisa",
      definition: "Depende do BUILD de ontem",
    });
    await createCard(as("member"), { project: "solar", title: "Nada a ver" });
    await createCard(as("member"), { project: "solar", title: "50% pronto" });

    const out = await query("member", { q: "build" });
    expect(refs(out).sort()).toEqual(["SOLAR-1", "SOLAR-2"]);
    expect(out).toMatchObject({ total: 2, scope_total: 4 });
    expect(refs(await query("member", { q: "solar-3" }))).toEqual(["SOLAR-3"]);
    expect(refs(await query("member", { q: "SOLAR-99999999999" }))).toEqual([]); // beyond int4 (CALDO-43)
    expect(refs(await query("member", { q: "%" }))).toEqual(["SOLAR-4"]);
  });

  it("filters by project, owner and requester; unknown or unreadable ones are not_found", async () => {
    await createCard(as("member"), { project: "solar", title: "Do member", status: "todo" });
    await createCard(as("member"), {
      project: "solar",
      title: "Pedido ao other",
      owner: "other",
      status: "todo",
    });
    await createCard(as("groveOnly"), { project: "grove", title: "Card do grove" });

    expect(refs(await query("member", { owner: "other" }))).toEqual(["SOLAR-2"]);
    expect(refs(await query("member", { requester: "member", owner: "member" }))).toEqual(["SOLAR-1"]);
    expect(refs(await query("admin", { project: "GROVE" }))).toEqual(["GROVE-1"]);
    expect(await errorOf(() => queryCards(as("member"), { project: "grove" }))).toMatchObject({
      code: "not_found",
    });
    expect(await errorOf(() => queryCards(as("member"), { owner: "ninguem" }))).toMatchObject({
      code: "not_found",
    });
  });

  it("filters by due window relative to today", async () => {
    await createCard(as("member"), { project: "solar", title: "Venceu" });
    await updateCard(as("member"), { ref: "SOLAR-1", due_on: "2026-11-09" });
    await createCard(as("member"), { project: "solar", title: "Hoje" });
    await updateCard(as("member"), { ref: "SOLAR-2", due_on: "2026-11-10" });
    await createCard(as("member"), { project: "solar", title: "Em vinte dias" });
    await updateCard(as("member"), { ref: "SOLAR-3", due_on: "2026-11-30" });
    await createCard(as("member"), { project: "solar", title: "Sem prazo" });

    const due = async (d: CardQueryInput["due"]) => refs(await query("member", { due: d })).sort();
    expect(await due("overdue")).toEqual(["SOLAR-1"]);
    expect(await due("next7")).toEqual(["SOLAR-2"]);
    expect(await due("next30")).toEqual(["SOLAR-2", "SOLAR-3"]);
    expect(await due("set")).toEqual(["SOLAR-1", "SOLAR-2", "SOLAR-3"]);
    expect(await due("none")).toEqual(["SOLAR-4"]);
    expect(refs(await query("member", { sort: "due" }))).toEqual(["SOLAR-1", "SOLAR-2", "SOLAR-3", "SOLAR-4"]);
  });

  it("attention keeps only stale doing cards and overdue waits", async () => {
    at("2026-11-04T13:00:00.000Z"); // Wednesday
    await createCard(as("member"), { project: "solar", title: "Parado", status: "doing", done_when: "x" });
    await createCard(as("member"), { project: "solar", title: "Andando", status: "doing", done_when: "x" });
    await createCard(as("member"), {
      project: "solar",
      title: "Espera vencida",
      status: "waiting",
      waiting_for: "resposta",
      recheck_on: "2026-11-08",
    });
    await createCard(as("member"), {
      project: "solar",
      title: "Espera futura",
      status: "waiting",
      waiting_for: "resposta",
      recheck_on: "2026-11-20",
    });
    at("2026-11-09T13:00:00.000Z");
    await logUpdate(as("member"), { ref: "SOLAR-2", text: "Andou" });
    at("2026-11-10T13:00:00.000Z");

    const out = await query("member", { attention: true });
    expect(refs(out).sort()).toEqual(["SOLAR-1", "SOLAR-3"]);
    const byRef = new Map(out.cards.map((c) => [c.ref, c]));
    expect(byRef.get("SOLAR-1")).toMatchObject({ stale_days: 3, overdue_days: null });
    expect(byRef.get("SOLAR-3")).toMatchObject({ stale_days: null, overdue_days: 2 });

    // Not stale yet one day earlier (Monday 11-09: Thu, Fri in between).
    at("2026-11-09T20:00:00.000Z");
    expect(refs(await query("member", { attention: true }))).toEqual(["SOLAR-3"]);
  });

  it("pages the result and clamps the page to the last one", async () => {
    for (let i = 1; i <= CARD_QUERY_PAGE_SIZE + 2; i += 1) {
      await createCard(as("member"), { project: "solar", title: `Card número ${i}` });
    }
    const first = await query("member", { sort: "created" });
    expect(first).toMatchObject({ total: CARD_QUERY_PAGE_SIZE + 2, pages: 2, page: 1 });
    expect(first.cards).toHaveLength(CARD_QUERY_PAGE_SIZE);
    const last = await query("member", { sort: "created", page: 9 });
    expect(last.page).toBe(2);
    expect(last.cards).toHaveLength(2);
  });

  it("shows a reader only the cards they own or asked for outside their projects", async () => {
    await createCard(as("member"), { project: "solar", title: "Pedido ao groveOnly" });
    // groveOnly is not a solar member: they read the card because they requested it.
    await w.db.update(card).set({ requesterId: w.users.groveOnly }).where(eq(card.number, 1));
    await createCard(as("member"), { project: "solar", title: "Outro da solar" });
    expect(refs(await query("groveOnly"))).toEqual(["SOLAR-1"]);
    expect(refs(await query("outsider"))).toEqual([]);
  });
});

describe("queryCards and setStatus", () => {
  it("drops a card from the open scope when it is done", async () => {
    await createCard(as("member"), { project: "solar", title: "Vai fechar", status: "todo" });
    await setStatus(as("member"), { ref: "SOLAR-1", status: "done", evidence: "ok", size: "small" });
    expect(refs(await query("member"))).toEqual([]);
  });
});
