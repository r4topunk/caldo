import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { AttentionResponse, CheckInResponseSchema } from "@/contracts";
import { getAttention } from "./attention";
import { createCard, setStatus } from "./cards";
import { checkIn } from "./checkin";
import { logUpdate } from "./events";
import { getPersonDay } from "./person-day";
import { createWorld, errorOf, type World } from "./testing";

let w: World;
beforeEach(async () => {
  w = await createWorld(); // Tuesday 2026-11-10 10:00 in São Paulo
  w.clock.set("2026-11-10T12:00:00.000Z");
  await createCard(as("member"), { project: "solar", title: "Card do member", status: "todo" }); // SOLAR-1
});

const as = (who: keyof World["users"]) => w.ctx(w.users[who]);
const tick = (iso: string) => w.clock.set(iso);

async function mentionRows(): Promise<{ handle: string }[]> {
  const res = await w.db.execute(
    sql.raw(`select u.handle from card_event_mention m join "user" u on u.id = m.user_id order by u.handle`),
  );
  return res.rows as { handle: string }[];
}

describe("log_update mentions", () => {
  it("records each person mentioned once, case-insensitively, without the author", async () => {
    await logUpdate(as("member"), { ref: "SOLAR-1", text: "@Lead e @lead, olha. cc @admin @member ana@x.com" });
    expect(await mentionRows()).toEqual([{ handle: "admin" }, { handle: "lead" }]);
  });

  it("rejects an unknown handle and a person without access, writing nothing", async () => {
    const err = await errorOf(() =>
      logUpdate(as("member"), { ref: "SOLAR-1", text: "@ninguem e @groveonly e @outsider" }),
    );
    expect(err).toMatchObject({
      code: "invalid_value",
      message:
        "Cannot mention: @ninguem (person not found); @groveonly (no access to project solar); @outsider (no access to project solar). Valid people: lead (lead), member (member), other (other), viewer (viewer).",
    });
    const res = await w.db.execute(sql.raw(`select count(*)::int as n from card_event where type = 'update'`));
    expect((res.rows[0] as { n: number }).n).toBe(0);
  });

  it("lists the project's people only when a handle is unknown", async () => {
    expect(await errorOf(() => logUpdate(as("member"), { ref: "SOLAR-1", text: "@outsider olha" }))).toEqual({
      code: "invalid_value",
      message: "Cannot mention: @outsider (no access to project solar).",
    });
    // The card's owner from outside the project is listed; people of other projects are not.
    await w.db.execute(sql.raw(`update card set owner_id = '${w.users.outsider}' where number = 1`));
    const err = (await errorOf(() => logUpdate(as("member"), { ref: "SOLAR-1", text: "@vito olha" }))) as {
      message: string;
    };
    expect(err.message).toBe(
      "Cannot mention: @vito (person not found). Valid people: lead (lead), member (member), other (other), outsider (outsider), viewer (viewer).",
    );
    expect(err.message).not.toContain("groveonly");
  });

  it("a card owner outside the project does not get the project's members in the list", async () => {
    await w.db.execute(sql.raw(`update card set owner_id = '${w.users.outsider}' where number = 1`));
    expect(await errorOf(() => logUpdate(as("outsider"), { ref: "SOLAR-1", text: "@vito olha" }))).toEqual({
      code: "invalid_value",
      message: "Cannot mention: @vito (person not found). Valid people: member (member), outsider (outsider).",
    });
  });

  it("suggests the handle when the typed name is part of it", async () => {
    const err = await errorOf(() => logUpdate(as("member"), { ref: "SOLAR-1", text: "@lea, revisa?" }));
    expect(err).toMatchObject({
      code: "invalid_value",
      message: expect.stringContaining(
        "Cannot mention: @lea (person not found; did you mean @lead?). Valid people: ",
      ),
    });
  });

  it("suggests the handle for an unknown owner", async () => {
    const err = await errorOf(() =>
      createCard(as("member"), { project: "solar", title: "Outro card", status: "todo", owner: "view" }),
    );
    expect(err).toMatchObject({
      code: "invalid_value",
      message: expect.stringContaining("Person not found in owner: view. Did you mean @viewer? Valid people: "),
    });
  });

  it("accepts a viewer of the project and the card's owner from outside it", async () => {
    await w.db.execute(sql.raw(`update card set owner_id = '${w.users.outsider}' where number = 1`));
    await logUpdate(as("member"), { ref: "SOLAR-1", text: "@viewer e @outsider, deem uma olhada" });
    expect(await mentionRows()).toEqual([{ handle: "outsider" }, { handle: "viewer" }]);
  });
});

describe("check_in mentions", () => {
  it("lists updates that mention me since my last check-in and leaves them out of followed_updates", async () => {
    await checkIn(as("lead")); // cursor
    await w.db.execute(
      sql.raw(
        `insert into card_follow (organization_id, card_id, user_id) select organization_id, id, '${w.users.lead}' from card where number = 1 on conflict do nothing`,
      ),
    );
    tick("2026-11-10T13:00:00.000Z");
    await logUpdate(as("member"), { ref: "SOLAR-1", text: "@lead preciso de você" });
    await logUpdate(as("member"), { ref: "SOLAR-1", text: "segui sozinho" });
    tick("2026-11-10T14:00:00.000Z");

    const out = await checkIn(as("lead"));
    expect(CheckInResponseSchema.parse(out)).toEqual(out);
    expect(out.mentions).toHaveLength(1);
    expect(out.mentions[0]).toMatchObject({ ref: "SOLAR-1" });
    expect(out.mentions[0].events.map((e) => e.body)).toEqual(["@lead preciso de você"]);
    expect(out.followed_updates[0].events.map((e) => e.body)).toEqual(["segui sozinho"]);

    const again = await checkIn(as("lead"));
    expect(again.mentions).toEqual([]);
  });
});

describe("attention mentions", () => {
  it("shows the latest unanswered mention per card until the person writes on it", async () => {
    await logUpdate(as("member"), { ref: "SOLAR-1", text: "@other primeira" });
    tick("2026-11-10T12:30:00.000Z");
    await logUpdate(as("member"), { ref: "SOLAR-1", text: "@other segunda" });

    const before = await getAttention(as("other"));
    expect(AttentionResponse.parse(before)).toEqual(before);
    expect(before.items).toEqual([
      expect.objectContaining({
        kind: "mention",
        ref: "SOLAR-1",
        text: "@other segunda",
        from: expect.objectContaining({ handle: "member" }),
      }),
    ]);

    // Another person's page shows it too, to someone who reads the card.
    const page = await getPersonDay(as("lead"), { handle: "other" });
    expect(page.attention.map((a) => a.kind)).toEqual(["mention"]);

    tick("2026-11-10T13:00:00.000Z");
    await logUpdate(as("other"), { ref: "SOLAR-1", text: "visto" });
    expect((await getAttention(as("other"))).items).toEqual([]);
  });
});

describe("attention mentions on closed cards", () => {
  it("leaves out mentions on done and discarded cards, in the queue, check_in and the person page", async () => {
    await createCard(as("member"), { project: "solar", title: "Segundo", status: "todo" }); // SOLAR-2
    await createCard(as("member"), { project: "solar", title: "Terceiro", status: "todo" }); // SOLAR-3
    for (const ref of ["SOLAR-1", "SOLAR-2", "SOLAR-3"]) {
      await logUpdate(as("member"), { ref, text: "@other olha" });
    }
    expect((await getAttention(as("other"))).items.map((i) => i.ref).sort()).toEqual(["SOLAR-1", "SOLAR-2", "SOLAR-3"]);

    await setStatus(as("member"), { ref: "SOLAR-1", status: "done", evidence: "feito", size: "small" });
    await setStatus(as("member"), { ref: "SOLAR-2", status: "discarded", reason: "não vai rolar" });

    const refs = (await getAttention(as("other"))).items.map((i) => i.ref);
    expect(refs).toEqual(["SOLAR-3"]);
    const page = await getPersonDay(as("lead"), { handle: "other" });
    expect(page.attention.map((a) => a.ref)).toEqual(["SOLAR-3"]);
    const out = await checkIn(as("other"));
    expect(out.attention_count).toBe(1);
    expect(out.pending.map((p) => p.ref)).toEqual([]);
  });
});

describe("check_in attention_count and pending", () => {
  it("counts the whole queue and lists the older requests and mentions the new lists leave out", async () => {
    // Old: a request to lead (SOLAR-2) and a mention of lead (on SOLAR-1).
    await createCard(as("member"), { project: "solar", title: "Pedido velho", owner: "lead", status: "todo" }); // SOLAR-2
    await logUpdate(as("member"), { ref: "SOLAR-1", text: "@lead velha" });
    tick("2026-11-10T13:00:00.000Z");
    await checkIn(as("lead")); // cursor

    // New: a request to lead (SOLAR-3) and a mention of lead on SOLAR-4.
    tick("2026-11-10T14:00:00.000Z");
    await createCard(as("member"), { project: "solar", title: "Pedido novo", owner: "lead", status: "todo" }); // SOLAR-3
    await createCard(as("member"), { project: "solar", title: "Quarto", status: "todo" }); // SOLAR-4
    await logUpdate(as("member"), { ref: "SOLAR-4", text: "@lead nova" });
    tick("2026-11-10T15:00:00.000Z");

    const attention = await getAttention(as("lead"));
    const out = await checkIn(as("lead"));
    expect(CheckInResponseSchema.parse(out)).toEqual(out);
    expect(attention.items.map((i) => i.ref)).toEqual(["SOLAR-2", "SOLAR-3", "SOLAR-1", "SOLAR-4"]);
    expect(out.attention_count).toBe(attention.items.length);
    expect(out.new_requests.map((r) => r.ref)).toEqual(["SOLAR-3"]);
    expect(out.mentions.map((m) => m.ref)).toEqual(["SOLAR-4"]);
    expect(out.pending).toEqual([
      { ref: "SOLAR-2", project: "solar", title: "Pedido velho", status: "todo", kind: "request", from: "member" },
      {
        ref: "SOLAR-1",
        project: "solar",
        title: "Card do member",
        status: "todo",
        kind: "mention",
        from: "member",
        text: "@lead velha",
        mentioned_at: expect.any(String),
      },
    ]);
  });

  it("is empty on a first check-in, where the new lists already show everything", async () => {
    await logUpdate(as("member"), { ref: "SOLAR-1", text: "@lead oi" });
    const out = await checkIn(as("lead"));
    expect(out.mentions.map((m) => m.ref)).toEqual(["SOLAR-1"]);
    expect(out.attention_count).toBe(1);
    expect(out.pending).toEqual([]);
  });
});
