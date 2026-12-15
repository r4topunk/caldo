import { beforeEach, describe, expect, it } from "vitest";
import { GetCardOutput } from "@/contracts";
import { createCard, getCard, updateCard } from "./cards";
import { citedRefs } from "./card-mentions";
import { getCardPage } from "./card-page";
import { logUpdate } from "./events";
import { createWorld, type World } from "./testing";

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

const as = (who: keyof World["users"]) => w.ctx(w.users[who]);
const refs = (list: { ref: string }[]) => list.map((c) => c.ref);

async function citations(who: keyof World["users"], ref: string) {
  const out = await getCard(as(who), { ref });
  expect(GetCardOutput.parse(out)).toEqual(out);
  return out.citations;
}

describe("citedRefs", () => {
  it("keeps card refs in order, once, upper case, and skips objectives, URLs and code", () => {
    expect(
      citedRefs([
        "Parte do SOLAR-12, ver solar-3 e SOLAR-12 de novo",
        null,
        "SOLAR-O1, `SOLAR-9`, https://x.dev/SOLAR-8, UTF-8, Depende do GROVE-2.",
      ]),
    ).toEqual(["SOLAR-12", "GROVE-2"]);
  });
});

describe("card citations", () => {
  it("reads both ways from fields and updates, without the card itself", async () => {
    await createCard(as("member"), { project: "solar", title: "Card principal", status: "todo" }); // SOLAR-1
    await createCard(as("member"), {
      project: "solar",
      title: "Parte do principal",
      status: "todo",
      definition: "Parte do SOLAR-1. Ver também SOLAR-2.",
    }); // SOLAR-2
    await createCard(as("member"), { project: "solar", title: "Outro card", status: "todo" }); // SOLAR-3
    w.clock.set("2026-11-10T15:00:00.000Z");
    await logUpdate(as("other"), { ref: "SOLAR-3", text: "Origem: SOLAR-1" });
    await createCard(as("member"), { project: "solar", title: "Card dez", status: "todo" }); // SOLAR-4
    await logUpdate(as("member"), { ref: "SOLAR-4", text: "Nada a ver com SOLAR-10 nem SOLAR-11" });

    expect(await citations("member", "SOLAR-2")).toEqual({
      cites: [{ ref: "SOLAR-1", title: "Card principal", status: "todo" }],
      cited_by: [],
    });
    const main = await citations("member", "SOLAR-1");
    expect(main.cites).toEqual([]);
    expect(refs(main.cited_by)).toEqual(["SOLAR-3", "SOLAR-2"]); // most recent citation first
  });

  it("does not match a longer number (SOLAR-1 is not SOLAR-10)", async () => {
    await createCard(as("member"), { project: "solar", title: "Card um", status: "todo" }); // SOLAR-1
    await createCard(as("member"), { project: "solar", title: "Card dois", status: "todo", definition: "Ver SOLAR-10" });
    expect((await citations("member", "SOLAR-1")).cited_by).toEqual([]);
  });

  it("follows edits: a definition that drops the ref stops citing", async () => {
    await createCard(as("member"), { project: "solar", title: "Card um", status: "todo" });
    await createCard(as("member"), { project: "solar", title: "Card dois", status: "todo", definition: "Ver SOLAR-1" });
    await updateCard(as("member"), { ref: "SOLAR-2", definition: "Sem citação" });
    expect((await citations("member", "SOLAR-1")).cited_by).toEqual([]);
  });

  it("hides cards the reader cannot read, both ways", async () => {
    await createCard(as("member"), { project: "solar", title: "Card da solar", status: "todo" }); // SOLAR-1
    await createCard(as("groveOnly"), {
      project: "grove",
      title: "Card da grove",
      status: "todo",
      definition: "Depende do SOLAR-1",
    }); // GROVE-1
    await logUpdate(as("member"), { ref: "SOLAR-1", text: "Ligado ao GROVE-1" });

    expect(await citations("member", "SOLAR-1")).toEqual({ cites: [], cited_by: [] });
    const admin = await citations("admin", "SOLAR-1");
    expect(refs(admin.cites)).toEqual(["GROVE-1"]);
    expect(refs(admin.cited_by)).toEqual(["GROVE-1"]);
  });

  it("is on the card page", async () => {
    await createCard(as("member"), { project: "solar", title: "Card um", status: "todo" });
    await createCard(as("member"), { project: "solar", title: "Card dois", status: "todo", definition: "Parte do SOLAR-1" });
    const out = await getCardPage(as("member"), { ref: "SOLAR-1" });
    expect(refs(out.citations.cited_by)).toEqual(["SOLAR-2"]);
  });
});
