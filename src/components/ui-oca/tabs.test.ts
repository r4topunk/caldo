import { describe, expect, it } from "vitest";
import { pickTab, tabHref } from "./tabs";

describe("pickTab", () => {
  const keys = ["open", "done", "act"] as const;
  it("returns the named tab, the first one when missing or unknown", () => {
    expect(pickTab("done", keys)).toBe("done");
    expect(pickTab(["act", "done"], keys)).toBe("act");
    expect(pickTab(undefined, keys)).toBe("open");
    expect(pickTab("nope", keys)).toBe("open");
  });
});

describe("tabHref", () => {
  it("drops the param for the default tab and keeps the other params", () => {
    expect(tabHref("/p/birch", {}, "tab", "open", "open")).toBe("/p/birch");
    expect(tabHref("/p/birch", { tab: "done", q: "x" }, "tab", "open", "open")).toBe("/p/birch?q=x");
    expect(tabHref("/p/birch", { q: "x", person: ["a", "b"] }, "tab", "done", "open")).toBe(
      "/p/birch?q=x&person=a&person=b&tab=done",
    );
  });
});
