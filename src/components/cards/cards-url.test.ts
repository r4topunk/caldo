import { describe, expect, it } from "vitest";
import { DEFAULT_CARDS_STATE, cardsQuery, cardsUrl, isFiltered, parseCardsParams } from "./cards-url";

describe("cards URL state", () => {
  it("parses every param and drops invalid ones", () => {
    const s = parseCardsParams({
      q: "  build ",
      status: "doing",
      project: "BIRCH",
      owner: "@Ralf",
      requester: "not a handle!",
      due: "next7",
      attention: "1",
      sort: "due",
      page: "3",
    });
    expect(s).toEqual({
      q: "build",
      status: "doing",
      project: "birch",
      workstream: null,
      owner: "ralf",
      requester: null,
      due: "next7",
      attention: true,
      sort: "due",
      page: 3,
    });
    expect(parseCardsParams({ status: "x", sort: "y", due: "z", page: "-1", attention: "yes" })).toEqual(
      DEFAULT_CARDS_STATE,
    );
    expect(parseCardsParams({ q: ["a", "b"], page: "2.5" })).toMatchObject({ q: "a", page: 1 });
  });

  it("writes only non-default values and round-trips", () => {
    expect(cardsUrl(DEFAULT_CARDS_STATE)).toBe("/cards");
    const s = { ...DEFAULT_CARDS_STATE, q: "a b", status: "all" as const, owner: "Ralf", page: 2 };
    const url = cardsUrl(s);
    expect(url).toBe("/cards?q=a+b&status=all&owner=ralf&page=2");
    const back = parseCardsParams(Object.fromEntries(new URL(url, "http://x").searchParams));
    expect(back).toEqual({ ...s, owner: "ralf" });
  });

  it("maps to the service input and tells when the list is narrowed", () => {
    expect(cardsQuery(DEFAULT_CARDS_STATE)).toEqual({ status: "open", sort: "recent", page: 1 });
    expect(cardsQuery({ ...DEFAULT_CARDS_STATE, attention: true, project: "birch" })).toMatchObject({
      attention: true,
      project: "birch",
    });
    expect(isFiltered({ ...DEFAULT_CARDS_STATE, status: "done", page: 4 })).toBe(false);
    expect(isFiltered({ ...DEFAULT_CARDS_STATE, due: "none" })).toBe(true);
  });
});
