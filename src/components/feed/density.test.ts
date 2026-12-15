import { describe, expect, it } from "vitest";
import { parseDensity } from "./density";

describe("parseDensity", () => {
  it("is comfortable unless the cookie says compact", () => {
    expect(parseDensity(undefined)).toBe("comfortable");
    expect(parseDensity("compact")).toBe("compact");
    expect(parseDensity("dense")).toBe("comfortable");
  });
});
