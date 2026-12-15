import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { card, cardEvent, cardFollow, user } from "@/db/schema";
import {
  CreateCardOutput,
  GetCardOutput,
  LogUpdateOutput,
  SearchCardsOutput,
  SetStatusOutput,
} from "@/contracts";
import { createCard, getCard, searchCards, setStatus, updateCard } from "./cards";
import { logUpdate } from "./events";
import { createWorld, errorOf, type World } from "./testing";

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

const base = { project: "solar", title: "Publicar o post de lançamento" };

async function eventsOf(ref: string) {
  const out = await getCard(w.ctx(w.users.admin), { ref });
  return [...out.events].reverse();
}

async function followers(ref: string) {
  const out = await getCard(w.ctx(w.users.admin), { ref });
  const [row] = await w.db
    .select()
    .from(card)
    .where(eq(card.number, Number(out.card.ref.split("-")[1])));
  const rows = await w.db.select().from(cardFollow).where(eq(cardFollow.cardId, row.id));
  return rows.map((r) => r.userId).sort();
}

describe("createCard", () => {
  it("creates in inbox by default with owner and requester = actor", async () => {
    const out = await createCard(w.ctx(w.users.member), base);
    expect(CreateCardOutput.parse(out)).toEqual(out);
    expect(out).toMatchObject({
      ref: "SOLAR-1",
      project: "solar",
      status: "inbox",
      owner: "member",
      requester: "member",
      created_by: "member",
      created_via: "claude-code",
      created_at: "2026-11-10T13:00:00.000Z",
    });
    const events = await eventsOf("SOLAR-1");
    expect(events.map((e) => e.type)).toEqual(["created"]);
    expect(events[0]).toMatchObject({ actor: "member", client: "claude-code" });
  });

  it("answers not_found before resolving handles in a project the actor cannot see", async () => {
    expect(
      await errorOf(() =>
        createCard(w.ctx(w.users.outsider), { ...base, project: "grove", owner: "nobody-here" }),
      ),
    ).toMatchObject({ code: "not_found" });
  });

  it("numbers cards per project, safely under concurrency", async () => {
    await createCard(w.ctx(w.users.member), base);
    const many = await Promise.all(
      Array.from({ length: 6 }, () => createCard(w.ctx(w.users.member), base)),
    );
    expect(many.map((c) => c.ref).sort()).toEqual(
      ["SOLAR-2", "SOLAR-3", "SOLAR-4", "SOLAR-5", "SOLAR-6", "SOLAR-7"].sort(),
    );
    const grove = await createCard(w.ctx(w.users.groveOnly), { ...base, project: "GROVE" });
    expect(grove.ref).toBe("GROVE-1");
  });

  it("auto-follows creator, owner and requester", async () => {
    await createCard(w.ctx(w.users.lead), { ...base, owner: "member", requester: "other" });
    expect(await followers("SOLAR-1")).toEqual(
      [w.users.lead, w.users.member, w.users.other].sort(),
    );
    const rows = await w.db.select().from(cardFollow);
    expect(rows.every((r) => r.reason === "auto")).toBe(true);
  });

  it("quick record: creates in done in one call", async () => {
    const out = await createCard(w.ctx(w.users.member), {
      ...base,
      status: "done",
      evidence: "https://x.com/solar/status/1",
      size: "small",
    });
    expect(out).toMatchObject({
      status: "done",
      size: "small",
      evidence: "https://x.com/solar/status/1",
      done_at: "2026-11-10T13:00:00.000Z",
    });
    const events = await eventsOf(out.ref);
    expect(events.map((e) => e.type)).toEqual(["created", "done"]);
    expect(events[1].data).toMatchObject({ size: "small" });
  });

  it("quick record without evidence and size lists every missing field", async () => {
    expect(await errorOf(() => createCard(w.ctx(w.users.member), { ...base, status: "done" })))
      .toEqual({
        code: "missing_fields",
        message: "To create the card in done, missing: evidence, size",
        missing: ["evidence", "size"],
      });
    expect(await w.db.select().from(card)).toHaveLength(0);
  });

  it("rejects a short title and an owner outside the project", async () => {
    expect(await errorOf(() => createCard(w.ctx(w.users.member), { ...base, title: "ab" })))
      .toMatchObject({ code: "invalid_value" });
    expect(
      await errorOf(() => createCard(w.ctx(w.users.member), { ...base, owner: "outsider" })),
    ).toEqual({
      code: "forbidden",
      message:
        "The card owner must be a member of the project. @outsider is not a member of solar. Members: lead (lead), member (member), other (other), viewer (viewer).",
    });
    expect(
      await errorOf(() => createCard(w.ctx(w.users.member), { ...base, owner: "ghost" })),
    ).toEqual({
      code: "invalid_value",
      message:
        "Person not found in owner: ghost. Valid people: lead (lead), member (member), other (other), viewer (viewer).",
    });
  });

  it("accepts a display name only one person has, ignoring case, accents and spacing", async () => {
    await w.db.update(user).set({ displayName: "Zimá Rodrigues" }).where(eq(user.id, w.users.other));
    await w.db.update(user).set({ displayName: "Lead Person" }).where(eq(user.id, w.users.lead));
    const out = await createCard(w.ctx(w.users.member), {
      ...base,
      owner: "  zima   RODRIGUES ",
      requester: "Lead Person",
    });
    expect(out).toMatchObject({ owner: "other", requester: "lead" });
  });

  it("a display name two people share is unknown and lists the people", async () => {
    await w.db.update(user).set({ displayName: "Vito" }).where(eq(user.id, w.users.other));
    await w.db.update(user).set({ displayName: "Vito" }).where(eq(user.id, w.users.lead));
    expect(await errorOf(() => createCard(w.ctx(w.users.member), { ...base, owner: "vito" }))).toEqual({
      code: "invalid_value",
      message:
        "Person not found in owner: vito. Did you mean @lead or @other? Valid people: lead (Vito), member (member), other (Vito), viewer (viewer).",
    });
  });

  it("a viewer creating for someone outside the project gets the plain permission error", async () => {
    expect(await errorOf(() => createCard(w.ctx(w.users.viewer), { ...base, owner: "outsider" }))).toEqual({
      code: "forbidden",
      message: "You do not have permission for this action in this project.",
    });
  });

  it("viewer is forbidden, outsider and unknown project get not_found", async () => {
    expect(await errorOf(() => createCard(w.ctx(w.users.viewer), base))).toMatchObject({
      code: "forbidden",
    });
    expect(
      await errorOf(() => createCard(w.ctx(w.users.outsider), { ...base, owner: "member" })),
    ).toMatchObject({ code: "not_found" });
    expect(
      await errorOf(() => createCard(w.ctx(w.users.member), { ...base, project: "nope" })),
    ).toMatchObject({ code: "not_found" });
  });

  it("org admin creates for a project member", async () => {
    const out = await createCard(w.ctx(w.users.admin), { ...base, owner: "member" });
    expect(out).toMatchObject({ owner: "member", requester: "admin" });
  });
});

describe("setStatus", () => {
  beforeEach(async () => {
    await createCard(w.ctx(w.users.member), base);
  });
  const me = () => w.ctx(w.users.member);

  it("todo needs an owner", async () => {
    await updateCard(me(), { ref: "SOLAR-1", owner: null });
    expect(await errorOf(() => setStatus(me(), { ref: "SOLAR-1", status: "todo" }))).toEqual({
      code: "missing_fields",
      message: "To move to todo, missing: owner",
      missing: ["owner"],
    });
    await updateCard(me(), { ref: "SOLAR-1", owner: "member" });
    const out = await setStatus(me(), { ref: "SOLAR-1", status: "todo" });
    expect(SetStatusOutput.parse(out).status).toBe("todo");
    const events = await eventsOf("SOLAR-1");
    expect(events.at(-1)).toMatchObject({
      type: "status_changed",
      data: { from: "inbox", to: "todo" },
    });
  });

  it("doing needs done_when and sets started_at only the first time", async () => {
    expect(await errorOf(() => setStatus(me(), { ref: "SOLAR-1", status: "doing" })))
      .toMatchObject({ code: "missing_fields", missing: ["done_when"] });
    const first = await setStatus(me(), {
      ref: "SOLAR-1",
      status: "doing",
      done_when: "Post publicado no X",
    });
    expect(first).toMatchObject({
      done_when: "Post publicado no X",
      started_at: "2026-11-10T13:00:00.000Z",
    });
    w.clock.set("2026-11-11T13:00:00.000Z");
    await setStatus(me(), { ref: "SOLAR-1", status: "todo" });
    const again = await setStatus(me(), { ref: "SOLAR-1", status: "doing" });
    expect(again.started_at).toBe("2026-11-10T13:00:00.000Z");
    // Two events in the same instant are kept 1 ms apart so the timeline stays ordered.
    expect(again.updated_at).toBe("2026-11-11T13:00:00.001Z");
  });

  it("waiting needs waiting_for and a recheck_on from today; leaving clears them", async () => {
    expect(await errorOf(() => setStatus(me(), { ref: "SOLAR-1", status: "waiting" })))
      .toMatchObject({ code: "missing_fields", missing: ["waiting_for", "recheck_on"] });
    expect(
      await errorOf(() =>
        setStatus(me(), {
          ref: "SOLAR-1",
          status: "waiting",
          waiting_for: "Aprovação do cliente",
          recheck_on: "2026-11-09",
        }),
      ),
    ).toMatchObject({ code: "invalid_value" });

    const waiting = await setStatus(me(), {
      ref: "SOLAR-1",
      status: "waiting",
      waiting_for: "Aprovação do cliente",
      recheck_on: "2026-11-10",
    });
    expect(waiting).toMatchObject({ waiting_for: "Aprovação do cliente", recheck_on: "2026-11-10" });

    const back = await setStatus(me(), { ref: "SOLAR-1", status: "todo" });
    expect(back).toMatchObject({ status: "todo", waiting_for: null, recheck_on: null });
    const types = (await eventsOf("SOLAR-1")).map((e) => e.type);
    expect(types).toEqual(["created", "waiting_opened", "waiting_closed"]);
  });

  it("done sets done_at and size; reopening clears done_at", async () => {
    expect(await errorOf(() => setStatus(me(), { ref: "SOLAR-1", status: "done" })))
      .toMatchObject({ code: "missing_fields", missing: ["evidence", "size"] });
    const done = await setStatus(me(), {
      ref: "SOLAR-1",
      status: "done",
      evidence: "PR #12 mergeado",
      size: "medium",
    });
    expect(done).toMatchObject({
      status: "done",
      evidence: "PR #12 mergeado",
      size: "medium",
      done_at: "2026-11-10T13:00:00.000Z",
    });
    const reopened = await setStatus(me(), { ref: "SOLAR-1", status: "todo" });
    expect(reopened.done_at).toBeNull();
    const events = await eventsOf("SOLAR-1");
    expect(events.map((e) => e.type)).toEqual(["created", "done", "reopened"]);
    expect(events[1]).toMatchObject({ body: "PR #12 mergeado", data: { size: "medium" } });
  });

  it("discard needs a reason, stored as the event body", async () => {
    expect(await errorOf(() => setStatus(me(), { ref: "SOLAR-1", status: "discarded" })))
      .toMatchObject({ code: "missing_fields", missing: ["reason"] });
    const out = await setStatus(me(), {
      ref: "SOLAR-1",
      status: "discarded",
      reason: "Duplicado de SOLAR-2",
    });
    expect(out.discarded_at).toBe("2026-11-10T13:00:00.000Z");
    const events = await eventsOf("SOLAR-1");
    expect(events.at(-1)).toMatchObject({ type: "discarded", body: "Duplicado de SOLAR-2" });
  });

  it("only owner/requester, lead and admin change status", async () => {
    const todo = { ref: "SOLAR-1", status: "todo" as const };
    expect(await errorOf(() => setStatus(w.ctx(w.users.other), todo))).toMatchObject({
      code: "forbidden",
    });
    expect(await errorOf(() => setStatus(w.ctx(w.users.viewer), todo))).toMatchObject({
      code: "forbidden",
    });
    expect(await errorOf(() => setStatus(w.ctx(w.users.outsider), todo))).toMatchObject({
      code: "not_found",
    });
    expect(await errorOf(() => setStatus(w.ctx(w.users.groveOnly), todo))).toMatchObject({
      code: "not_found",
    });
    await setStatus(w.ctx(w.users.lead), todo);
    await setStatus(w.ctx(w.users.admin), { ref: "SOLAR-1", status: "inbox" });
    expect(await errorOf(() => setStatus(me(), { ref: "SOLAR-99", status: "todo" })))
      .toMatchObject({ code: "not_found" });
  });
});

describe("updateCard", () => {
  beforeEach(async () => {
    await createCard(w.ctx(w.users.member), { ...base, definition: "Texto antigo" });
  });
  const me = () => w.ctx(w.users.member);

  it("writes one field_changed event per changed field with before/after", async () => {
    const out = await updateCard(me(), {
      ref: "SOLAR-1",
      title: "Publicar o post de lançamento v2",
      definition: "Texto antigo",
      due_on: "2026-11-20",
      priority: 2,
    });
    expect(out).toMatchObject({ due_on: "2026-11-20", priority: 2 });
    const changed = (await eventsOf("SOLAR-1")).filter((e) => e.type === "field_changed");
    expect(changed.map((e) => e.data)).toEqual([
      {
        field: "title",
        before: "Publicar o post de lançamento",
        after: "Publicar o post de lançamento v2",
      },
      { field: "due_on", before: null, after: "2026-11-20" },
      { field: "priority", before: null, after: 2 },
    ]);
  });

  it("does nothing when no field changes", async () => {
    await updateCard(me(), { ref: "SOLAR-1", definition: "Texto antigo" });
    expect((await eventsOf("SOLAR-1")).map((e) => e.type)).toEqual(["created"]);
  });

  it("changing the owner moves the automatic follows and records handles", async () => {
    await w.db.insert(cardFollow).values({
      organizationId: w.orgId,
      cardId: (await w.db.select().from(card))[0].id,
      userId: w.users.viewer,
      reason: "manual",
    });
    await updateCard(me(), { ref: "SOLAR-1", owner: "other", requester: "lead" });
    // member stays as creator; viewer's manual follow is kept.
    expect(await followers("SOLAR-1")).toEqual(
      [w.users.member, w.users.other, w.users.lead, w.users.viewer].sort(),
    );
    await updateCard(w.ctx(w.users.lead), { ref: "SOLAR-1", owner: "lead" });
    expect(await followers("SOLAR-1")).toEqual(
      [w.users.member, w.users.lead, w.users.viewer].sort(),
    );
    const changed = (await eventsOf("SOLAR-1")).filter((e) => e.type === "field_changed");
    expect(changed.map((e) => e.data)).toEqual([
      { field: "owner", before: "member", after: "other" },
      { field: "requester", before: "member", after: "lead" },
      { field: "owner", before: "other", after: "lead" },
    ]);
  });

  it("rejects an empty owner outside inbox and an owner outside the project", async () => {
    await setStatus(me(), { ref: "SOLAR-1", status: "todo" });
    expect(await errorOf(() => updateCard(me(), { ref: "SOLAR-1", owner: null }))).toMatchObject({
      code: "invalid_value",
    });
    expect(await errorOf(() => updateCard(me(), { ref: "SOLAR-1", owner: "outsider" })))
      .toMatchObject({ code: "forbidden" });
  });

  it("resolves a new owner by display name and names the member rule for outsiders", async () => {
    await setStatus(me(), { ref: "SOLAR-1", status: "todo" });
    await w.db.update(user).set({ displayName: "Outro Membro" }).where(eq(user.id, w.users.other));
    await w.db.update(user).set({ displayName: "Fora Daqui" }).where(eq(user.id, w.users.outsider));
    expect((await updateCard(me(), { ref: "SOLAR-1", owner: "outro membro" })).owner).toBe("other");
    const err = (await errorOf(() => updateCard(w.ctx(w.users.other), { ref: "SOLAR-1", owner: "Fora Daqui" }))) as {
      code: string;
      message: string;
    };
    expect(err.code).toBe("forbidden");
    expect(err.message).toContain("@outsider is not a member of solar. Members: lead (lead)");
  });

  it("an unknown owner or requester lists the project's people and the card's own", async () => {
    await w.db.update(card).set({ requesterId: w.users.outsider });
    const people =
      "Valid people: lead (lead), member (member), other (other), outsider (outsider), viewer (viewer).";
    expect(await errorOf(() => updateCard(me(), { ref: "SOLAR-1", requester: "xvito" }))).toEqual({
      code: "invalid_value",
      message: `Person not found in requester: xvito. ${people}`,
    });
    expect(await errorOf(() => updateCard(me(), { ref: "SOLAR-1", owner: "vito" }))).toEqual({
      code: "invalid_value",
      message: `Person not found in owner: vito. ${people}`,
    });
  });

  it("a requester outside the project sees only the card's owner and requester in the list", async () => {
    await w.db.update(card).set({ requesterId: w.users.outsider });
    expect(await errorOf(() => updateCard(w.ctx(w.users.outsider), { ref: "SOLAR-1", owner: "vito" }))).toEqual({
      code: "invalid_value",
      message: "Person not found in owner: vito. Valid people: member (member), outsider (outsider).",
    });
  });

  it("members who are not owner or requester cannot edit", async () => {
    expect(await errorOf(() => updateCard(w.ctx(w.users.other), { ref: "SOLAR-1", priority: 1 })))
      .toMatchObject({ code: "forbidden" });
  });
});

describe("getCard", () => {
  it("returns subtasks and the last 30 events newest first", async () => {
    await createCard(w.ctx(w.users.member), base);
    for (let i = 0; i < 35; i++) {
      w.clock.set(new Date(Date.UTC(2026, 10, 10, 14, i)).toISOString());
      await logUpdate(w.ctx(w.users.other), { ref: "solar-1", text: `Passo ${i}` });
    }
    const out = await getCard(w.ctx(w.users.viewer), { ref: "SOLAR-1" });
    expect(GetCardOutput.parse(out)).toEqual(out);
    expect(out.events).toHaveLength(30);
    expect(out.events[0].body).toBe("Passo 34");
    expect(out.events[29].body).toBe("Passo 5");
    expect(out.subtasks).toEqual([]);
  });

  it("is not_found without project access", async () => {
    await createCard(w.ctx(w.users.member), base);
    expect(await errorOf(() => getCard(w.ctx(w.users.outsider), { ref: "SOLAR-1" })))
      .toMatchObject({ code: "not_found" });
  });
});

describe("logUpdate", () => {
  beforeEach(async () => {
    await createCard(w.ctx(w.users.member), base);
  });

  it("members append update events; card.updated_at moves", async () => {
    w.clock.set("2026-11-10T15:00:00.000Z");
    const event = await logUpdate(w.ctx(w.users.other, "codex"), {
      ref: "SOLAR-1",
      text: "  Rascunho pronto  ",
      link: "https://docs.example.com/x",
    });
    expect(LogUpdateOutput.parse(event)).toMatchObject({
      ref: "SOLAR-1",
      type: "update",
      actor: "other",
      client: "codex",
      body: "Rascunho pronto",
      link: "https://docs.example.com/x",
      created_at: "2026-11-10T15:00:00.000Z",
    });
    const [row] = await w.db.select().from(card);
    expect(row.updatedAt.toISOString()).toBe("2026-11-10T15:00:00.000Z");
  });

  it("viewers are forbidden, outsiders get not_found", async () => {
    expect(await errorOf(() => logUpdate(w.ctx(w.users.viewer), { ref: "SOLAR-1", text: "x" })))
      .toMatchObject({ code: "forbidden" });
    expect(await errorOf(() => logUpdate(w.ctx(w.users.outsider), { ref: "SOLAR-1", text: "x" })))
      .toMatchObject({ code: "not_found" });
    const events = await w.db
      .select()
      .from(cardEvent)
      .where(and(eq(cardEvent.type, "update")));
    expect(events).toHaveLength(0);
  });
});

describe("searchCards", () => {
  beforeEach(async () => {
    await createCard(w.ctx(w.users.member), { ...base, title: "Corrigir login do portal" });
    w.clock.set("2026-11-10T13:01:00.000Z");
    await createCard(w.ctx(w.users.member), {
      ...base,
      title: "Escrever release",
      definition: "Notas do LOGIN novo",
      owner: "other",
    });
    w.clock.set("2026-11-10T13:02:00.000Z");
    await createCard(w.ctx(w.users.groveOnly), { ...base, project: "grove", title: "Login grove" });
  });

  it("matches title or definition, newest first, within readable projects", async () => {
    const out = await searchCards(w.ctx(w.users.member), { query: "login" });
    expect(SearchCardsOutput.parse(out)).toEqual(out);
    expect(out.cards.map((c) => c.ref)).toEqual(["SOLAR-2", "SOLAR-1"]);
    const admin = await searchCards(w.ctx(w.users.admin), { query: "login" });
    expect(admin.cards.map((c) => c.ref)).toEqual(["GROVE-1", "SOLAR-2", "SOLAR-1"]);
    expect((await searchCards(w.ctx(w.users.outsider), {})).cards).toEqual([]);
  });

  it("filters by project, owner and status, and limits", async () => {
    const byOwner = await searchCards(w.ctx(w.users.member), { owner: "other" });
    expect(byOwner.cards.map((c) => c.ref)).toEqual(["SOLAR-2"]);
    expect(byOwner.cards[0].owner).toBe("other");
    await setStatus(w.ctx(w.users.member), { ref: "SOLAR-1", status: "todo" });
    const todo = await searchCards(w.ctx(w.users.member), { status: "todo" });
    expect(todo.cards.map((c) => c.ref)).toEqual(["SOLAR-1"]);
    const limited = await searchCards(w.ctx(w.users.admin), { limit: 1 });
    expect(limited.cards).toHaveLength(1);
    const grove = await searchCards(w.ctx(w.users.admin), { project: "grove" });
    expect(grove.cards.map((c) => c.ref)).toEqual(["GROVE-1"]);
    expect(await errorOf(() => searchCards(w.ctx(w.users.member), { project: "grove" })))
      .toMatchObject({ code: "not_found" });
    expect((await searchCards(w.ctx(w.users.member), { query: "100%_" })).cards).toEqual([]);
  });

  it("owner filter accepts a unique display name", async () => {
    await w.db.update(user).set({ displayName: "Outra Pessoa" }).where(eq(user.id, w.users.other));
    const out = await searchCards(w.ctx(w.users.member), { owner: "outra pessoa" });
    expect(out.cards.map((c) => c.ref)).toEqual(["SOLAR-2"]);
  });

  it('owner "me" is the actor, in any case', async () => {
    const mine = await searchCards(w.ctx(w.users.member), { owner: "me" });
    expect(mine.cards.map((c) => c.ref)).toEqual(["SOLAR-1"]);
    expect((await searchCards(w.ctx(w.users.other), { owner: "ME" })).cards.map((c) => c.ref)).toEqual([
      "SOLAR-2",
    ]);
  });

  it("an unknown owner is invalid_value listing only the people the actor can see", async () => {
    const visible =
      "Valid people: lead (lead), member (member), other (other), viewer (viewer).";
    expect(await errorOf(() => searchCards(w.ctx(w.users.member), { owner: "ralf" }))).toEqual({
      code: "invalid_value",
      message: `Person not found in owner: ralf. ${visible}`,
    });
    // A person who exists but shares no readable project with the actor is unknown too.
    const hidden = (await errorOf(() => searchCards(w.ctx(w.users.member), { owner: "groveonly" }))) as {
      code: string;
      message: string;
    };
    expect(hidden).toEqual({
      code: "invalid_value",
      message: `Person not found in owner: groveonly. ${visible}`,
    });
    // Org admins see every member.
    const admin = (await errorOf(() => searchCards(w.ctx(w.users.admin), { owner: "ralf" }))) as {
      message: string;
    };
    expect(admin.message).toContain("groveonly (groveOnly)");
    expect(admin.message).toContain("outsider (outsider)");
  });

  it("total counts every match before the limit", async () => {
    for (let i = 0; i < 11; i++) {
      await createCard(w.ctx(w.users.member), { ...base, title: `Revisar item ${i}` });
    }
    const out = await searchCards(w.ctx(w.users.member), { query: "revisar" });
    expect(SearchCardsOutput.parse(out)).toEqual(out);
    expect(out.cards).toHaveLength(10);
    expect(out.total).toBe(11);
    expect((await searchCards(w.ctx(w.users.member), { query: "revisar", limit: 3 })).total).toBe(11);
    expect((await searchCards(w.ctx(w.users.member), { query: "login" })).total).toBe(2);
  });
});
