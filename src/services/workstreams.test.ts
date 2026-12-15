import { beforeEach, describe, expect, it } from "vitest";
import { cardEvent } from "@/db/schema";
import { eq } from "drizzle-orm";
import { createWorkstream, updateWorkstream } from "./admin/workstreams";
import { getCardPage } from "./card-page";
import { queryCards } from "./card-query";
import { createCard, getCard, searchCards, updateCard } from "./cards";
import { getProjectPage } from "./project-page";
import { createWorld, errorOf, type World } from "./testing";

let w: World;

beforeEach(async () => {
  w = await createWorld();
  const lead = w.ctx(w.users.lead);
  await createWorkstream(lead, { slug: "solar", name: "Portal" });
  await createWorkstream(lead, { slug: "solar", name: "Site" });
});

describe("cards with a workstream", () => {
  it("create_card takes the slug or the name and returns the slug", async () => {
    const member = w.ctx(w.users.member);
    const a = await createCard(member, { project: "solar", workstream: "portal", title: "Corrigir o botão" });
    const b = await createCard(member, { project: "solar", workstream: "Site", title: "Revisar o portfólio" });
    const c = await createCard(member, { project: "solar", title: "Definir a rotina" });
    expect([a.workstream, b.workstream, c.workstream]).toEqual(["portal", "site", null]);
    expect((await getCard(member, { ref: a.ref })).card.workstream).toBe("portal");
  });

  it("an unknown or archived workstream is invalid_value listing the valid ones", async () => {
    const member = w.ctx(w.users.member);
    expect(
      await errorOf(() => createCard(member, { project: "solar", workstream: "tesouro", title: "Pagar o Pinata" })),
    ).toEqual({ code: "invalid_value", message: "Workstream not found: tesouro. Workstreams of the project: portal, site." });
    await updateWorkstream(w.ctx(w.users.lead), { slug: "solar", workstream: "site", archived: true });
    expect(
      await errorOf(() => createCard(member, { project: "solar", workstream: "site", title: "Revisar o portfólio" })),
    ).toEqual({ code: "invalid_value", message: "Workstream archived: Site. Workstreams of the project: portal." });
  });

  it("another project's workstream is not accepted", async () => {
    expect(
      await errorOf(() =>
        createCard(w.ctx(w.users.groveOnly), { project: "grove", workstream: "portal", title: "Votar a proposta" }),
      ),
    ).toEqual({ code: "invalid_value", message: "Workstream not found: portal. The project has no workstreams." });
  });

  it("update_card sets and clears it, recording names on the timeline", async () => {
    const member = w.ctx(w.users.member);
    const card = await createCard(member, { project: "solar", title: "Corrigir o botão" });
    expect((await updateCard(member, { ref: card.ref, workstream: "portal" })).workstream).toBe("portal");
    expect((await updateCard(member, { ref: card.ref, workstream: "site" })).workstream).toBe("site");
    expect((await updateCard(member, { ref: card.ref, workstream: null })).workstream).toBeNull();
    const events = await w.db.select().from(cardEvent).where(eq(cardEvent.type, "field_changed")).orderBy(cardEvent.createdAt);
    expect(events.map((e) => e.data)).toEqual([
      { field: "workstream", before: null, after: "Portal" },
      { field: "workstream", before: "Portal", after: "Site" },
      { field: "workstream", before: "Site", after: null },
    ]);
  });

  it("a member who cannot edit the card cannot move it to another workstream", async () => {
    const card = await createCard(w.ctx(w.users.other), { project: "solar", title: "Corrigir o botão" });
    expect(await errorOf(() => updateCard(w.ctx(w.users.member), { ref: card.ref, workstream: "portal" }))).toMatchObject({
      code: "forbidden",
    });
  });
});

describe("search_cards", () => {
  it("filters by workstream and lists the project's active workstreams", async () => {
    const member = w.ctx(w.users.member);
    await createCard(member, { project: "solar", workstream: "portal", title: "Corrigir o botão" });
    await createCard(member, { project: "solar", title: "Definir a rotina" });
    const out = await searchCards(member, { project: "solar", workstream: "portal" });
    expect(out.cards.map((c) => c.title)).toEqual(["Corrigir o botão"]);
    expect(out.workstreams).toEqual([
      { slug: "portal", name: "Portal" },
      { slug: "site", name: "Site" },
    ]);
    expect((await searchCards(member, { query: "botão" })).workstreams).toBeUndefined();
  });

  it("a workstream filter needs the project", async () => {
    expect(await errorOf(() => searchCards(w.ctx(w.users.member), { workstream: "portal" }))).toMatchObject({
      code: "invalid_value",
    });
  });
});

describe("read screens", () => {
  it("Projeto lists workstreams with open counts and narrows open cards by one", async () => {
    const member = w.ctx(w.users.member);
    await createCard(member, { project: "solar", workstream: "portal", title: "Corrigir o botão" });
    await createCard(member, { project: "solar", title: "Definir a rotina" });

    const all = await getProjectPage(member, { slug: "solar" });
    expect(all.workstreams).toEqual([
      { slug: "portal", name: "Portal", open_count: 1 },
      { slug: "site", name: "Site", open_count: 0 },
    ]);
    expect(all.workstream).toBeNull();
    if (all.tab !== "open") throw new Error("open tab");
    expect(all.groups.flatMap((g) => g.cards.map((c) => c.workstream?.slug ?? null))).toEqual([null, "portal"]);

    const portal = await getProjectPage(member, { slug: "solar", workstream: "portal" });
    if (portal.tab !== "open") throw new Error("open tab");
    expect(portal.workstream).toEqual({ slug: "portal", name: "Portal" });
    expect(portal.open_count).toBe(2);
    expect(portal.groups.flatMap((g) => g.cards.map((c) => c.title))).toEqual(["Corrigir o botão"]);

    expect(await errorOf(() => getProjectPage(member, { slug: "solar", workstream: "nada" }))).toMatchObject({
      code: "not_found",
    });
  });

  it("an archived workstream leaves the chips once it has no open card", async () => {
    await updateWorkstream(w.ctx(w.users.lead), { slug: "solar", workstream: "site", archived: true });
    const page = await getProjectPage(w.ctx(w.users.member), { slug: "solar" });
    expect(page.workstreams.map((x) => x.slug)).toEqual(["portal"]);
  });

  it("/cards filters by workstream within a project and labels rows", async () => {
    const member = w.ctx(w.users.member);
    await createCard(member, { project: "solar", workstream: "site", title: "Revisar o portfólio" });
    await createCard(member, { project: "solar", title: "Definir a rotina" });
    const out = await queryCards(member, { project: "solar", workstream: "site" });
    expect(out.cards.map((c) => [c.title, c.workstream?.name])).toEqual([["Revisar o portfólio", "Site"]]);
    expect(out.filters.workstreams.map((x) => x.slug)).toEqual(["portal", "site"]);
    expect((await queryCards(member, {})).filters.workstreams).toEqual([]);
    expect(await errorOf(() => queryCards(member, { workstream: "site" }))).toMatchObject({ code: "invalid_value" });
  });

  it("the card page shows the workstream", async () => {
    const member = w.ctx(w.users.member);
    const card = await createCard(member, { project: "solar", workstream: "portal", title: "Corrigir o botão" });
    expect((await getCardPage(member, { ref: card.ref })).workstream).toEqual({ slug: "portal", name: "Portal" });
  });
});
