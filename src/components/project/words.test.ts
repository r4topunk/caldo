import { describe, expect, it } from "vitest";
import type { ProjectPageMember } from "@/contracts";
import { feedWords } from "@/components/feed/words";
import { parseProjectParams, projectWords } from "./words";

const { alertSummary, askedShort, dueText, headSub, leadsText, weekLabel } = projectWords("pt");
const { overdueShort } = feedWords("pt");

const member = (name: string, role: ProjectPageMember["role"]): ProjectPageMember => ({
  person: { handle: name, name, avatar_url: null },
  role,
  open_count: 0,
});

describe("project words", () => {
  it("parses the URL state with defaults for unknown values", () => {
    expect(parseProjectParams({})).toEqual({ tab: "open", weeks: 4, period: "week" });
    expect(parseProjectParams({ tab: "done", weeks: "8", period: "day" })).toEqual({
      tab: "done",
      weeks: 8,
      period: "day",
    });
    expect(parseProjectParams({ tab: "board", weeks: "-1" })).toMatchObject({ tab: "open", weeks: 4 });
    expect(parseProjectParams({ weeks: "9999" }).weeks).toBe(104);
    expect(parseProjectParams({ tab: ["people", "done"] }).tab).toBe("people");
  });

  it("writes the head", () => {
    expect(headSub(12, 5)).toBe("12 abertos, 5 feitos nesta semana");
    expect(headSub(1, 1)).toBe("1 aberto, 1 feito nesta semana");
    expect(leadsText([member("skyler", "lead"), member("mari", "member")])).toBe("líder: skyler");
    expect(leadsText([member("a", "lead"), member("b", "lead")])).toBe("líderes: a, b");
    expect(leadsText([member("mari", "member")])).toBeNull();
  });

  it("summarizes alerts", () => {
    expect(alertSummary(1, 1)).toBe("1 espera vencida, 1 parado");
    expect(alertSummary(2, 0)).toBe("2 esperas vencidas");
    expect(alertSummary(0, 3)).toBe("3 parados");
    expect(alertSummary(0, 0)).toBeNull();
  });

  it("writes row facts relative to today", () => {
    expect(overdueShort(0)).toBe("vence hoje");
    expect(overdueShort(1)).toBe("venceu ontem");
    expect(overdueShort(4)).toBe("venceu há 4 dias");
    expect(dueText("2026-11-20", "2026-11-12")).toEqual({ text: "prazo 20 nov", late: false });
    expect(dueText("2026-11-12", "2026-11-12")).toEqual({ text: "prazo hoje", late: false });
    expect(dueText("2026-11-11", "2026-11-12")).toEqual({ text: "prazo era 11 nov", late: true });
    expect(askedShort("2026-11-12", "2026-11-12")).toBe("pediu hoje");
    expect(askedShort("2026-11-11", "2026-11-12")).toBe("pediu ontem");
    expect(askedShort("2026-11-09", "2026-11-12")).toBe("pediu em 9 nov");
  });

  it("labels weeks", () => {
    expect(weekLabel("2026-11-09", "2026-11-15", "2026-11-12")).toBe("Esta semana");
    expect(weekLabel("2026-11-02", "2026-11-08", "2026-11-12")).toBe("Semana passada");
    expect(weekLabel("2026-10-26", "2026-11-01", "2026-11-12")).toBe("26 de outubro a 1 de novembro");
  });
});

describe("project words in English", () => {
  const en = projectWords("en");
  it("writes the head, alerts and row facts", () => {
    expect(en.headSub(12, 1)).toBe("12 open, 1 done this week");
    expect(en.leadsText([member("a", "lead"), member("b", "lead")])).toBe("leads: a, b");
    expect(en.alertSummary(2, 1)).toBe("2 overdue waits, 1 idle");
    expect(en.dueText("2026-11-11", "2026-11-12")).toEqual({ text: "was due Nov 11", late: true });
    expect(en.askedShort("2026-11-09", "2026-11-12")).toBe("asked on Nov 9");
    expect(en.weekLabel("2026-11-09", "2026-11-15", "2026-11-12")).toBe("This week");
    expect(en.weekLabel("2026-10-26", "2026-11-01", "2026-11-12")).toBe("October 26 to November 1");
  });

  it("has the same UI keys as PT-BR", () => {
    expect(Object.keys(en.ui).sort()).toEqual(Object.keys(projectWords("pt").ui).sort());
  });
});
