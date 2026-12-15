import { describe, expect, it } from "vitest";
import { workstreamSlug } from "./workstream";

describe("workstreamSlug", () => {
  it("lower-cases, drops accents and joins words with dashes", () => {
    expect(workstreamSlug("Portal")).toBe("portal");
    expect(workstreamSlug("  Tesouro & Grants ")).toBe("tesouro-grants");
    expect(workstreamSlug("Comunicação")).toBe("comunicacao");
  });

  it("is empty without letters or digits", () => {
    expect(workstreamSlug("--- !")).toBe("");
  });
});
