import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { card, subtask } from "@/db/schema";
import { CardPageResponse } from "@/contracts";
import { createCard, setStatus } from "./cards";
import { getCardPage } from "./card-page";
import { logUpdate } from "./events";
import { createWorld, errorOf, type World } from "./testing";
import { getViewer } from "./viewer";

let w: World;
beforeEach(async () => {
  w = await createWorld(); // clock: Tuesday 2026-11-10 10:00 in São Paulo
});

const at = (iso: string) => w.clock.set(iso);
const as = (who: keyof World["users"]) => w.ctx(w.users[who]);

async function page(who: keyof World["users"], ref: string) {
  const out = await getCardPage(as(who), { ref });
  expect(CardPageResponse.parse(out)).toEqual(out);
  return out;
}

describe("getCardPage", () => {
  it("returns the card with people, project and every event newest first", async () => {
    await createCard(as("member"), { project: "solar", title: "Card da solar", status: "todo" });
    at("2026-11-10T14:00:00.000Z");
    await setStatus(as("member"), {
      ref: "SOLAR-1",
      status: "waiting",
      waiting_for: "assinaturas",
      recheck_on: "2026-11-12",
    });
    at("2026-11-10T15:00:00.000Z");
    await logUpdate(as("other"), { ref: "SOLAR-1", text: "Andou", link: "https://github.com/o/r/pull/7" });

    const out = await page("member", "solar-1");
    expect(out.today).toBe("2026-11-10");
    expect(out.project).toMatchObject({ slug: "solar", name: "SOLAR" });
    expect(out.card).toMatchObject({
      ref: "SOLAR-1",
      status: "waiting",
      outcome: "waiting",
      owner: { handle: "member" },
      requester: { handle: "member" },
      waiting_for: "assinaturas",
      recheck_on: "2026-11-12",
      evidence: null,
      evidence_link: null,
    });
    expect(out.events.map((e) => e.kind)).toEqual(["update", "waiting", "created"]);
    expect(out.links).toEqual([
      { url: "https://github.com/o/r/pull/7", kind: "pull_request", label: "r #7", evidence: false },
    ]);
  });

  it("splits done evidence into a sentence or a link chip", async () => {
    await createCard(as("member"), {
      project: "solar",
      title: "Feito com link",
      status: "done",
      evidence: "https://github.com/o/r/pull/9",
      size: "small",
    });
    await createCard(as("member"), {
      project: "solar",
      title: "Feito com frase",
      status: "done",
      evidence: "Publicado no site",
      size: "small",
    });
    const link = await page("member", "SOLAR-1");
    expect(link.card.evidence).toBeNull();
    expect(link.card.evidence_link).toMatchObject({ kind: "pull_request", label: "r #9", evidence: true });
    expect(link.events.map((e) => e.kind)).toEqual(["recorded_done"]);
    const text = await page("member", "SOLAR-2");
    expect(text.card).toMatchObject({ evidence: "Publicado no site", evidence_link: null });
  });

  it("returns definition, creation, start, subtasks by position and followers", async () => {
    await createCard(as("member"), {
      project: "solar",
      title: "Card com tudo",
      definition: "Primeiro build externo.",
      owner: "other",
      status: "todo",
    });
    at("2026-11-10T14:30:00.000Z");
    await setStatus(as("other"), { ref: "SOLAR-1", status: "doing", done_when: "o time instala" });
    const [row] = await w.db.select().from(card).where(eq(card.number, 1));
    await w.db.insert(subtask).values([
      { organizationId: w.orgId, cardId: row.id, title: "Segundo", position: 2 },
      {
        organizationId: w.orgId,
        cardId: row.id,
        title: "Primeiro",
        position: 1,
        doneAt: new Date("2026-11-10T14:40:00.000Z"),
        doneBy: w.users.other,
      },
    ]);

    const out = await page("member", "SOLAR-1");
    expect(out.card).toMatchObject({
      definition: "Primeiro build externo.",
      created_at: "2026-11-10T13:00:00.000Z",
      created_via: "claude-code",
      started_at: "2026-11-10T14:30:00.000Z",
    });
    expect(out.subtasks.map((s) => [s.title, s.done])).toEqual([
      ["Primeiro", true],
      ["Segundo", false],
    ]);
    expect(out.followers.map((p) => p.handle).sort()).toEqual(["member", "other"]);
  });

  it("has no subtasks and no started_at on a fresh card", async () => {
    await createCard(as("member"), { project: "solar", title: "Card simples" });
    const out = await page("member", "SOLAR-1");
    expect(out.subtasks).toEqual([]);
    expect(out.card).toMatchObject({ definition: null, started_at: null });
    expect(out.followers.map((p) => p.handle)).toEqual(["member"]);
  });

  it("is not_found for a card the viewer cannot read or an unknown ref", async () => {
    await createCard(as("groveOnly"), { project: "grove", title: "Card do grove" });
    expect(await errorOf(() => getCardPage(as("member"), { ref: "GROVE-1" }))).toMatchObject({
      code: "not_found",
    });
    expect(await errorOf(() => getCardPage(as("member"), { ref: "SOLAR-99" }))).toMatchObject({
      code: "not_found",
    });
    expect((await page("admin", "GROVE-1")).card.ref).toBe("GROVE-1");
  });

  it("is not_found, not a database error, for a number beyond int4 (CALDO-43)", async () => {
    for (const ref of ["ID-99999999999", "SOLAR-2147483648", "SOLAR-0"]) {
      expect(await errorOf(() => getCardPage(as("member"), { ref }))).toMatchObject({ code: "not_found" });
    }
  });
});

describe("getViewer", () => {
  it("returns the person and the organization name", async () => {
    expect(await getViewer(as("member"))).toEqual({
      person: { handle: "member", name: "member", avatar_url: null },
      organization: { slug: "solar", name: "SOLAR" },
    });
  });
});
