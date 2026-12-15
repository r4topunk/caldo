import { describe, expect, it } from "vitest";
import { parseCardRef, splitCardRefs, type CardRefPart } from "./card-ref";

const refs = (text: string) => splitCardRefs(text).filter((p): p is { ref: string } => typeof p !== "string").map((p) => p.ref);
const join = (parts: CardRefPart[]) => parts.map((p) => (typeof p === "string" ? p : p.ref)).join("");

describe("splitCardRefs", () => {
  it("finds refs at the start, after spaces and punctuation", () => {
    expect(refs("GROVE-34 e (SOLAR-2), veja BIRCH-100: ok")).toEqual(["GROVE-34", "SOLAR-2", "BIRCH-100"]);
  });

  it("keeps the sentence punctuation out of the ref", () => {
    expect(refs("depende do CALDO-43.")).toEqual(["CALDO-43"]);
    expect(splitCardRefs("ver CALDO-43.")).toEqual(["ver ", { ref: "CALDO-43" }, "."]);
  });

  it("joins back to the original text", () => {
    const text = "Movido para GROVE-34 (era SOLAR-1). https://x.com/c/GROVE-34 e `CALDO-1` fim";
    expect(join(splitCardRefs(text))).toBe(text);
  });

  it("returns the text alone when there is no ref", () => {
    expect(splitCardRefs("nada aqui")).toEqual(["nada aqui"]);
    expect(splitCardRefs("")).toEqual([]);
  });

  it("ignores refs inside URLs", () => {
    expect(refs("https://caldo.example.com/c/GROVE-34 e http://a.com/?ref=SOLAR-1")).toEqual([]);
    expect(refs("ver www.x.com/GROVE-34 mas GROVE-35 sim")).toEqual(["GROVE-35"]);
  });

  it("ignores refs inside inline code", () => {
    expect(refs("rode `pnpm x GROVE-34` e veja GROVE-35")).toEqual(["GROVE-35"]);
  });

  it("needs word boundaries", () => {
    expect(refs("xGROVE-34 GROVE-34x GROVE-34-foo foo-GROVE-34 a/GROVE-34 GROVE-34/b GROVE-34.md")).toEqual([]);
    expect(refs("grove-34 G-34 1GROVE-34")).toEqual([]);
  });

  it("does not take emails, handles or hashtags", () => {
    expect(refs("ana@GROVE-34.com @GROVE-34 #GROVE-34")).toEqual([]);
  });

  it("skips well-known standards that share the shape", () => {
    expect(refs("UTF-8, ERC-20, EIP-7702, SHA-256 e GPT-4 mas SOLAR-7")).toEqual(["SOLAR-7"]);
  });

  it("links a ref at the end of a sentence next to a URL", () => {
    expect(refs("PR https://github.com/o/r/pull/1 resolve GROVE-34")).toEqual(["GROVE-34"]);
  });

  it("caps the number to what card.number (int4) holds: no leading zero, at most 9 digits (CALDO-43)", () => {
    expect(refs("ID-99999999999 SOLAR-2147483648 SOLAR-007 SOLAR-0")).toEqual([]);
    expect(refs("SOLAR-999999999 e SOLAR-1")).toEqual(["SOLAR-999999999", "SOLAR-1"]);
  });
});

describe("splitCardRefs: objective refs (CALDO-41)", () => {
  it("marks SOLAR-O1 as an objective ref with the same boundaries as cards", () => {
    expect(splitCardRefs("avança SOLAR-O1 via SOLAR-56.")).toEqual([
      "avança ",
      { ref: "SOLAR-O1", objective: true },
      " via ",
      { ref: "SOLAR-56" },
      ".",
    ]);
    expect(refs("xSOLAR-O1 SOLAR-O1x SOLAR-O0 solar-o1 `SOLAR-O2` https://x.dev/SOLAR-O3")).toEqual([]);
  });
});

describe("parseCardRef", () => {
  it("splits slug and number, refusing numbers outside a positive int4 (CALDO-43)", () => {
    expect(parseCardRef(" solar-42 ")).toEqual({ slug: "solar", number: 42 });
    expect(parseCardRef("SOLAR-2147483647")).toEqual({ slug: "SOLAR", number: 2147483647 });
    expect(parseCardRef("SOLAR-2147483648")).toBeNull();
    expect(parseCardRef("ID-99999999999999999999999")).toBeNull();
    expect(parseCardRef("SOLAR-0")).toBeNull();
    expect(parseCardRef("SOLAR")).toBeNull();
  });
});
