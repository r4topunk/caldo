import { describe, expect, it } from "vitest";
import type { FeedCardEvent } from "@/contracts";
import { feedWords } from "@/components/feed/words";
import { meWords } from "./words";

const { checkText, followedVerb, recordedLine } = meWords("pt");
const { dayMonth, dayTitle, overdueShort } = feedWords("pt");

const base = {
  id: "00000000-0000-4000-8000-000000000000",
  at: "2026-11-12T14:48:00.000Z",
  on: "2026-11-12",
  actor: { handle: "ralf", name: "ralf", avatar_url: null },
  client: "claude-code",
};

describe("me words", () => {
  it("formats days", () => {
    expect(dayTitle("2026-11-12")).toBe("quinta, 12 de novembro");
    expect(dayMonth("2026-11-16")).toBe("16 nov");
  });

  it("words an overdue wait", () => {
    expect(overdueShort(0)).toBe("vence hoje");
    expect(overdueShort(1)).toBe("venceu ontem");
    expect(overdueShort(2)).toBe("venceu há 2 dias");
  });

  it("words the check-in state in the organization timezone", () => {
    const tz = "America/Sao_Paulo";
    expect(checkText({ checked_in_at: null, checked_out_at: null }, tz)).toBe("Sem check-in hoje");
    expect(checkText({ checked_in_at: "2026-11-12T12:12:00.000Z", checked_out_at: null }, tz)).toBe(
      "Check-in às 09:12, sem check-out",
    );
    expect(
      checkText({ checked_in_at: "2026-11-12T12:12:00.000Z", checked_out_at: "2026-11-12T21:00:00.000Z" }, tz),
    ).toBe("Check-in às 09:12, check-out às 18:00");
  });

  it("words what was recorded today", () => {
    const update: FeedCardEvent = { ...base, kind: "update", text: "Build enviado.", link: null };
    expect(recordedLine(update, "ralf")).toEqual({ what: "registro", pay: "Build enviado." });
    const started: FeedCardEvent = { ...base, kind: "started", from: "todo", done_when: "x" };
    expect(recordedLine(started, "ralf")).toEqual({ what: "entrou em Fazendo", pay: null });
    const done: FeedCardEvent = { ...base, kind: "done", evidence: "Ata publicada", size: "small" };
    expect(recordedLine(done, "ralf")).toEqual({ what: "feito, pequena", pay: "Ata publicada." });
    const link: FeedCardEvent = { ...base, kind: "recorded_done", evidence: "https://x.dev/1", size: null };
    expect(recordedLine(link, "ralf")).toEqual({ what: "feito", pay: null });
    const waiting: FeedCardEvent = { ...base, kind: "waiting", waiting_for: "aprovação", recheck_on: "2026-11-16" };
    expect(recordedLine(waiting, "ralf")).toEqual({ what: "entrou em Aguardando", pay: "aprovação." });
  });

  it("words someone else's latest event on a followed card", () => {
    expect(followedVerb({ ...base, kind: "update", text: "x", link: null }, "me")).toBe("registrou");
    expect(followedVerb({ ...base, kind: "done", evidence: null, size: null }, "me")).toBe("concluiu");
  });
});

describe("me words in English", () => {
  const en = meWords("en");
  it("words the check-in state, the recorded lines and followed cards", () => {
    const tz = "America/Sao_Paulo";
    expect(en.checkText({ checked_in_at: null, checked_out_at: null }, tz)).toBe("No check-in today");
    expect(en.checkText({ checked_in_at: "2026-11-12T12:12:00.000Z", checked_out_at: null }, tz)).toBe(
      "Checked in at 09:12, no check-out",
    );
    const done: FeedCardEvent = { ...base, kind: "done", evidence: "Minutes published", size: "small" };
    expect(en.recordedLine(done, "ralf")).toEqual({ what: "done, small", pay: "Minutes published." });
    expect(en.followedVerb({ ...base, kind: "done", evidence: null, size: null }, "me")).toBe("finished it");
    expect(en.peopleCount(1)).toBe("1 person");
    expect(en.peopleCount(3)).toBe("3 people");
  });

  it("has the same UI keys as PT-BR", () => {
    expect(Object.keys(en.ui).sort()).toEqual(Object.keys(meWords("pt").ui).sort());
  });
});
