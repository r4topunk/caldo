import { beforeEach, describe, expect, it } from "vitest";
import { OrgSettingsSchema } from "@/contracts";
import { createWorld, errorOf, type World } from "../testing";
import { canonicalTimezone, getOrgSettings, updateOrg } from "./org";

let w: World;

beforeEach(async () => {
  w = await createWorld();
});

describe("organization settings", () => {
  it("reads the settings", async () => {
    expect(OrgSettingsSchema.parse(await getOrgSettings(w.ctx(w.users.admin)))).toEqual({
      slug: "solar",
      name: "SOLAR",
      timezone: "America/Sao_Paulo",
      stale_days: 3,
    });
  });

  it("updates name, timezone and stale days", async () => {
    const out = await updateOrg(w.ctx(w.users.admin), {
      name: "SOLAR Agency",
      timezone: "Europe/Lisbon",
      stale_days: 5,
    });
    expect(out).toMatchObject({ name: "SOLAR Agency", timezone: "Europe/Lisbon", stale_days: 5 });
  });

  it("refuses a timezone that is not IANA", async () => {
    expect(await errorOf(() => updateOrg(w.ctx(w.users.admin), { timezone: "Marte/Olympus" }))).toMatchObject({
      code: "invalid_value",
    });
  });

  it.each(["lead", "member", "outsider"] as const)("%s gets not_found", async (who) => {
    expect(await errorOf(() => getOrgSettings(w.ctx(w.users[who])))).toMatchObject({ code: "not_found" });
    expect(await errorOf(() => updateOrg(w.ctx(w.users[who]), { name: "X" }))).toMatchObject({
      code: "not_found",
    });
  });
});

describe("canonicalTimezone", () => {
  it("returns the IANA name or null", () => {
    expect(canonicalTimezone("America/Sao_Paulo")).toBe("America/Sao_Paulo");
    expect(canonicalTimezone("nope/nope")).toBeNull();
  });
});
