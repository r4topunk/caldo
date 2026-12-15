/** CALDO-33: a card with co-owners, across writes, permissions, queues and read models. */
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { card, cardFollow } from "@/db/schema";
import { CreateCardOutput, GetCardOutput } from "@/contracts";
import { getAttention } from "./attention";
import { getCardPage } from "./card-page";
import { queryCards } from "./card-query";
import { createCard, getCard, searchCards, setStatus, updateCard } from "./cards";
import { checkIn } from "./checkin";
import { getMyDay, listPeople } from "./person-day";
import { getProjectPage } from "./project-page";
import { createWorld, errorOf, type World } from "./testing";

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

const base = { project: "solar", title: "Gravar o vídeo de lançamento" };

async function followers(ref: string) {
  const [row] = await w.db.select().from(card).where(eq(card.number, Number(ref.split("-")[1])));
  const rows = await w.db.select().from(cardFollow).where(eq(cardFollow.cardId, row.id));
  return rows.map((r) => r.userId).sort();
}

describe("create_card with co_owners", () => {
  it("stores co-owners, leaves the owner and repeats out, and auto-follows them", async () => {
    const out = await createCard(w.ctx(w.users.lead), {
      ...base,
      owner: "member",
      co_owners: ["other", "member", "Other", "lead"],
      status: "todo",
    });
    expect(CreateCardOutput.parse(out)).toEqual(out);
    expect(out).toMatchObject({ owner: "member", co_owners: ["other", "lead"] });
    expect(await followers(out.ref)).toEqual([w.users.lead, w.users.member, w.users.other].sort());
  });

  it("defaults to no co-owners", async () => {
    const out = await createCard(w.ctx(w.users.member), base);
    expect(out.co_owners).toEqual([]);
  });

  it("a co-owner outside the project is forbidden and names the rule", async () => {
    const err = await errorOf(() => createCard(w.ctx(w.users.member), { ...base, co_owners: ["outsider"] }));
    expect(err).toMatchObject({ code: "forbidden" });
    expect((err as Error).message).toContain("co-owner");
    expect((err as Error).message).toContain("@outsider");
  });

  it("an unknown co-owner is invalid_value naming the field", async () => {
    const err = await errorOf(() => createCard(w.ctx(w.users.member), { ...base, co_owners: ["ninguem"] }));
    expect(err).toMatchObject({ code: "invalid_value" });
    expect((err as Error).message).toContain("co_owners");
  });
});

describe("update_card co_owners", () => {
  beforeEach(async () => {
    await createCard(w.ctx(w.users.lead), { ...base, owner: "lead" });
  });

  it("replaces the list, records one field_changed with handles and moves follows", async () => {
    await updateCard(w.ctx(w.users.lead), { ref: "SOLAR-1", co_owners: ["member", "other"] });
    const out = await updateCard(w.ctx(w.users.lead), { ref: "SOLAR-1", co_owners: ["other"] });
    expect(out.co_owners).toEqual(["other"]);
    const { events } = GetCardOutput.parse(await getCard(w.ctx(w.users.lead), { ref: "SOLAR-1" }));
    const changes = events.filter((e) => e.type === "field_changed").reverse();
    expect(changes.map((e) => e.data)).toEqual([
      { field: "co_owners", before: [], after: ["member", "other"] },
      { field: "co_owners", before: ["member", "other"], after: ["other"] },
    ]);
    expect(await followers("SOLAR-1")).toEqual([w.users.lead, w.users.other].sort());
  });

  it("the same list in another order changes nothing", async () => {
    await updateCard(w.ctx(w.users.lead), { ref: "SOLAR-1", co_owners: ["member", "other"] });
    await updateCard(w.ctx(w.users.lead), { ref: "SOLAR-1", co_owners: ["other", "member"] });
    const { events } = await getCard(w.ctx(w.users.lead), { ref: "SOLAR-1" });
    expect(events.filter((e) => e.type === "field_changed")).toHaveLength(1);
  });

  it("making a co-owner the owner takes them off the list", async () => {
    await updateCard(w.ctx(w.users.lead), { ref: "SOLAR-1", co_owners: ["member", "other"] });
    const out = await updateCard(w.ctx(w.users.lead), { ref: "SOLAR-1", owner: "member" });
    expect(out).toMatchObject({ owner: "member", co_owners: ["other"] });
  });

  it("removing the owner in inbox clears the co-owners; co-owners without an owner are refused", async () => {
    await updateCard(w.ctx(w.users.lead), { ref: "SOLAR-1", co_owners: ["member"] });
    const out = await updateCard(w.ctx(w.users.lead), { ref: "SOLAR-1", owner: null });
    expect(out).toMatchObject({ owner: null, co_owners: [] });
    expect(
      await errorOf(() => updateCard(w.ctx(w.users.lead), { ref: "SOLAR-1", co_owners: ["member"] })),
    ).toMatchObject({ code: "invalid_value" });
  });

  it("a new co-owner from another project is forbidden", async () => {
    expect(
      await errorOf(() => updateCard(w.ctx(w.users.lead), { ref: "SOLAR-1", co_owners: ["groveOnly"] })),
    ).toMatchObject({ code: "forbidden" });
  });
});

describe("a co-owner acts like the owner", () => {
  beforeEach(async () => {
    await createCard(w.ctx(w.users.lead), { ...base, owner: "lead", co_owners: ["member"], status: "todo" });
  });

  it("edits fields and changes status", async () => {
    await updateCard(w.ctx(w.users.member), { ref: "SOLAR-1", title: "Gravar o teaser" });
    const out = await setStatus(w.ctx(w.users.member), {
      ref: "SOLAR-1",
      status: "doing",
      done_when: "Vídeo publicado",
    });
    expect(out).toMatchObject({ title: "Gravar o teaser", status: "doing" });
  });

  it("other members still cannot edit", async () => {
    expect(
      await errorOf(() => updateCard(w.ctx(w.users.other), { ref: "SOLAR-1", title: "Outro título" })),
    ).toMatchObject({ code: "forbidden" });
  });
});

describe("queues and read models include co-owned cards", () => {
  beforeEach(async () => {
    await createCard(w.ctx(w.users.lead), {
      ...base,
      owner: "lead",
      co_owners: ["member"],
      status: "doing",
      done_when: "Vídeo publicado",
    });
  });

  it('search_cards owner "me" and a handle match co-owners; output lists them', async () => {
    const me = await searchCards(w.ctx(w.users.member), { owner: "me" });
    expect(me.cards).toMatchObject([{ ref: "SOLAR-1", owner: "lead", co_owners: ["member"] }]);
    const byHandle = await searchCards(w.ctx(w.users.lead), { owner: "member" });
    expect(byHandle.total).toBe(1);
    const nobody = await searchCards(w.ctx(w.users.lead), { owner: "other" });
    expect(nobody.total).toBe(0);
  });

  it("check_in: mine and new_requests include the co-owned card", async () => {
    const out = await checkIn(w.ctx(w.users.member));
    expect(out.mine.map((c) => c.ref)).toContain("SOLAR-1");
    expect(out.new_requests.map((c) => c.ref)).toContain("SOLAR-1");
  });

  it("Meu dia lists it with the other owner; Time counts it for both", async () => {
    const day = await getMyDay(w.ctx(w.users.member));
    expect(day.open.doing).toMatchObject([{ ref: "SOLAR-1", shared_with: [{ handle: "lead" }] }]);
    const team = await listPeople(w.ctx(w.users.member));
    const doingOf = (h: string) => team.people.find((p) => p.person.handle === h)?.doing_count;
    expect(doingOf("member")).toBe(1);
    expect(doingOf("lead")).toBe(1);
  });

  it("stale doing cards reach every responsible person's attention queue", async () => {
    w.clock.set("2026-11-17T13:00:00.000Z");
    const items = (await getAttention(w.ctx(w.users.member))).items;
    expect(items).toMatchObject([{ ref: "SOLAR-1", kind: "stale", mine: true, owner: { handle: "lead" } }]);
  });

  it("card page, /cards owner filter and project open counts", async () => {
    const page = await getCardPage(w.ctx(w.users.member), { ref: "SOLAR-1" });
    expect(page.card.co_owners.map((p) => p.handle)).toEqual(["member"]);
    const cards = await queryCards(w.ctx(w.users.lead), { owner: "member" });
    expect(cards.cards.map((c) => c.ref)).toEqual(["SOLAR-1"]);
    const proj = await getProjectPage(w.ctx(w.users.lead), { slug: "solar" });
    const openOf = (h: string) => proj.members.find((m) => m.person.handle === h)?.open_count;
    expect(openOf("member")).toBe(1);
    expect(openOf("lead")).toBe(1);
  });

  it("a project viewer who is a co-owner gets the owner's rights", async () => {
    await createCard(w.ctx(w.users.lead), { ...base, owner: "lead", co_owners: ["viewer"] });
    const out = await updateCard(w.ctx(w.users.viewer), { ref: "SOLAR-2", title: "Editar o vídeo" });
    expect(out).toMatchObject({ title: "Editar o vídeo", co_owners: ["viewer"] });
  });
});
