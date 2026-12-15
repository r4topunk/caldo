import { beforeEach, describe, expect, it } from "vitest";
import { ListWorkstreamsOutput } from "@/contracts";
import { createCard, setStatus } from "../cards";
import { createWorld, errorOf, type World } from "../testing";
import { createWorkstream, listWorkstreams, updateWorkstream } from "./workstreams";

let w: World;

beforeEach(async () => {
  w = await createWorld();
});

describe("createWorkstream", () => {
  it.each(["lead", "admin"] as const)("%s creates one; the slug comes from the name", async (who) => {
    const out = ListWorkstreamsOutput.parse(
      await createWorkstream(w.ctx(w.users[who]), { slug: "solar", name: "Comunicação" }),
    );
    expect(out.workstreams).toEqual([{ slug: "comunicacao", name: "Comunicação", archived: false, open_count: 0 }]);
  });

  it.each(["member", "viewer"] as const)("%s gets forbidden", async (who) => {
    expect(await errorOf(() => createWorkstream(w.ctx(w.users[who]), { slug: "solar", name: "Portal" }))).toMatchObject({
      code: "forbidden",
    });
  });

  it.each(["outsider", "groveOnly"] as const)("%s (no access to the project) gets not_found", async (who) => {
    expect(await errorOf(() => createWorkstream(w.ctx(w.users[who]), { slug: "solar", name: "Portal" }))).toMatchObject({
      code: "not_found",
    });
  });

  it("refuses a name that makes the same slug, or none", async () => {
    await createWorkstream(w.ctx(w.users.lead), { slug: "solar", name: "Portal" });
    expect(await errorOf(() => createWorkstream(w.ctx(w.users.lead), { slug: "solar", name: "pórtal" }))).toMatchObject({
      code: "invalid_value",
      message: "The workstream Portal already exists in this project.",
    });
    expect(await errorOf(() => createWorkstream(w.ctx(w.users.lead), { slug: "solar", name: "!!" }))).toMatchObject({
      code: "invalid_value",
    });
  });

  it("the same name may exist in another project", async () => {
    await createWorkstream(w.ctx(w.users.admin), { slug: "solar", name: "Site" });
    const out = await createWorkstream(w.ctx(w.users.admin), { slug: "grove", name: "Site" });
    expect(out.workstreams.map((x) => x.slug)).toEqual(["site"]);
  });
});

describe("listWorkstreams and updateWorkstream", () => {
  it("counts open cards, renames with the slug, archives and keeps archived ones last", async () => {
    const lead = w.ctx(w.users.lead);
    await createWorkstream(lead, { slug: "solar", name: "Portal" });
    await createWorkstream(lead, { slug: "solar", name: "Site" });
    await createCard(lead, { project: "solar", workstream: "portal", title: "Corrigir o botão" });
    const done = await createCard(lead, { project: "solar", workstream: "portal", title: "Puxar marcações" });
    await setStatus(lead, { ref: done.ref, status: "discarded", reason: "duplicado" });

    let out = await listWorkstreams(lead, { slug: "solar" });
    expect(out.workstreams.map((x) => [x.slug, x.open_count])).toEqual([
      ["portal", 1],
      ["site", 0],
    ]);

    out = await updateWorkstream(lead, { slug: "solar", workstream: "site", name: "Site da SOLAR" });
    expect(out.workstreams.map((x) => x.slug)).toEqual(["portal", "site-da-solar"]);

    out = await updateWorkstream(lead, { slug: "solar", workstream: "portal", archived: true });
    expect(out.workstreams.map((x) => [x.slug, x.archived])).toEqual([
      ["site-da-solar", false],
      ["portal", true],
    ]);
  });

  it("renaming onto another workstream's slug is invalid; an unknown one is not_found", async () => {
    const lead = w.ctx(w.users.lead);
    await createWorkstream(lead, { slug: "solar", name: "Portal" });
    await createWorkstream(lead, { slug: "solar", name: "Site" });
    expect(await errorOf(() => updateWorkstream(lead, { slug: "solar", workstream: "site", name: "Portal" }))).toMatchObject({
      code: "invalid_value",
    });
    expect(await errorOf(() => updateWorkstream(lead, { slug: "solar", workstream: "nada", archived: true }))).toMatchObject({
      code: "not_found",
    });
  });
});
