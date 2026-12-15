import { describe, expect, it } from "vitest";
import { projectsWords } from "./words";

describe("project directory words", () => {
  it("counts in PT-BR and English", () => {
    const pt = projectsWords("pt");
    const en = projectsWords("en");
    expect([pt.people(1), pt.people(3), pt.open(1), pt.open(0)]).toEqual(["1 pessoa", "3 pessoas", "1 aberto", "0 abertos"]);
    expect([en.people(1), en.people(3), en.role.viewer]).toEqual(["1 person", "3 people", "viewer"]);
  });
});
