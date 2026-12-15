import { describe, expect, it } from "vitest";
import { parseMentions, splitMentions } from "./mention";

describe("parseMentions", () => {
  it("finds handles at the start, after spaces and punctuation", () => {
    expect(parseMentions("@ana viu, (@bruno) e @carla-x: ok")).toEqual(["ana", "bruno", "carla-x"]);
  });

  it("drops sentence punctuation after the handle", () => {
    expect(parseMentions("valeu @xvito. falou @ralf_")).toEqual(["xvito", "ralf"]);
  });

  it("ignores emails, paths and doubled @", () => {
    expect(parseMentions("ana@x.com github.com/@foo @@bar")).toEqual([]);
  });

  it("dedupes case-insensitively, keeping the first spelling", () => {
    expect(parseMentions("@Ana e @ana e @ANA")).toEqual(["Ana"]);
  });
});

describe("splitMentions", () => {
  it("joins back to the original text", () => {
    const text = "fala @ana. olha o PR de @bruno-x, ok? mail ana@x.com";
    const parts = splitMentions(text);
    expect(parts.map((p) => (typeof p === "string" ? p : `@${p.handle}`)).join("")).toBe(text);
    expect(parts.filter((p) => typeof p !== "string")).toEqual([{ handle: "ana" }, { handle: "bruno-x" }]);
  });

  it("returns the text alone when there is no mention", () => {
    expect(splitMentions("nada aqui")).toEqual(["nada aqui"]);
  });
});
