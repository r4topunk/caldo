import { describe, expect, it } from "vitest";
import { activeItem } from "./sidebar";

describe("activeItem", () => {
  it("maps a path to its sidebar item", () => {
    expect(activeItem("/me")).toBe("me");
    expect(activeItem("/feed")).toBe("feed");
    expect(activeItem("/cards")).toBe("cards");
    expect(activeItem("/team")).toBe("team");
    expect(activeItem("/u/xvito")).toBe("team");
    expect(activeItem("/p/BIRCH")).toBe("p:birch");
    expect(activeItem("/p/birch/x")).toBe("p:birch");
    expect(activeItem("/settings")).toBe("settings");
    expect(activeItem("/settings/agents")).toBe("agents");
    expect(activeItem("/connect")).toBe("agents");
    expect(activeItem("/admin")).toBe("admin");
    expect(activeItem("/projects")).toBe("projects");
    expect(activeItem("/c/BIRCH-12")).toBeNull();
    expect(activeItem(null)).toBeNull();
  });
});
