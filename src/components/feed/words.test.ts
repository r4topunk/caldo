import { describe, expect, it } from "vitest";
import type { FeedCardEvent, Person } from "@/contracts";
import { feedWords, initials } from "./words";

const {
  askedText,
  dayHeading,
  eventsText,
  eventDetail,
  eventPhrase,
  eventTime,
  factText,
  linkName,
  longDate,
  overdueText,
  phraseText,
  rangeText,
  recheckRelative,
  recordedLateText,
  shortDate,
  staleText,
  summaryText,
  whenText,
} = feedWords("pt");

const p = (handle: string, name = handle): Person => ({ handle, name, avatar_url: null });
const base = { id: "00000000-0000-4000-8000-000000000000", at: "2026-11-11T19:48:00.000Z", on: "2026-11-11", actor: p("skyler", "xvito"), client: "claude-code" };
const say = (e: FeedCardEvent, viewer = "ralfdev", people: Person[] = []) =>
  phraseText(eventPhrase(e, (h) => people.find((x) => x.handle === h) ?? null), viewer);

describe("eventPhrase: every kind, past tense, matching the mock", () => {
  it("phrases status moves", () => {
    expect(say({ ...base, kind: "waiting", waiting_for: "x", recheck_on: "2026-11-13" })).toBe("pôs em espera");
    expect(say({ ...base, kind: "started", from: "todo", done_when: null })).toBe("começou");
    expect(say({ ...base, kind: "started", from: "todo", done_when: "a tela cobre a sheet." })).toBe(
      "começou. Pronto quando a tela cobre a sheet",
    );
    expect(say({ ...base, kind: "done", evidence: null, size: null })).toBe("concluiu");
    expect(say({ ...base, kind: "recorded_done", evidence: null, size: null })).toBe("registrou como feito");
    expect(say({ ...base, kind: "discarded", reason: "não precisa" })).toBe("descartou");
    expect(say({ ...base, kind: "update", text: "t", link: null })).toBe("registrou uma atualização");
    expect(say({ ...base, kind: "created", status: "todo" })).toBe("criou o card");
    expect(say({ ...base, kind: "waiting_closed", to: "doing", waiting_for: "x" })).toBe("encerrou a espera");
    expect(say({ ...base, kind: "moved", from: "doing", to: "todo" })).toBe("moveu para A fazer");
    expect(say({ ...base, kind: "moved", from: null, to: null })).toBe("mudou o status");
    expect(say({ ...base, kind: "reopened", from: "done", to: "doing" })).toBe("reabriu em Fazendo");
    expect(say({ ...base, kind: "reopened", from: null, to: null })).toBe("reabriu");
  });

  it("names the person a request is for, and the viewer as você", () => {
    const e: FeedCardEvent = { ...base, kind: "requested", to: p("rfontes", "Rodrigo Fontes"), status: "todo" };
    expect(say(e)).toBe("pediu para Rodrigo Fontes");
    expect(say(e, "rfontes")).toBe("pediu para você");
  });

  it("phrases field changes with the value as one unit", () => {
    const f = (field: string, after: string | number | null): FeedCardEvent => ({
      ...base,
      kind: "field_changed",
      field,
      before: null,
      after,
    });
    expect(say(f("due_on", "2026-11-20"))).toBe("mudou o prazo para sex, 20 nov");
    expect(say(f("due_on", null))).toBe("tirou o prazo");
    expect(say(f("owner", "gabe"), "ralfdev", [p("gabe", "Gabriel")])).toBe("mudou o dono para Gabriel");
    expect(say(f("title", "Novo título"))).toBe("mudou o título para Novo título");
    expect(say(f("done_when", "algo longo"))).toBe("mudou o critério de pronto");
    expect(say(f("priority", 2))).toBe("mudou a prioridade para 2");
    expect(say(f("co_owners", "gabe, xvito"), "xvito", [p("gabe", "Gabriel"), p("xvito", "Vito")])).toBe(
      "mudou os co-responsáveis para Gabriel, você",
    );
    expect(say(f("co_owners", ""))).toBe("tirou os co-responsáveis");
  });

  it("phrases linking and unlinking an objective (CALDO-41)", () => {
    const o = (before: string | null, after: string | null): FeedCardEvent => ({
      ...base,
      kind: "field_changed",
      field: "objective",
      before,
      after,
    });
    expect(say(o(null, "SOLAR-O1"))).toBe("ligou ao objetivo SOLAR-O1");
    expect(say(o("SOLAR-O1", null))).toBe("desligou do objetivo SOLAR-O1");
    expect(say(o("SOLAR-O1", "SOLAR-O2"))).toBe("ligou ao objetivo SOLAR-O2");
    const en = feedWords("en");
    expect(en.phraseText(en.eventPhrase(o(null, "SOLAR-O1")), "x")).toBe("linked it to objective SOLAR-O1");
    expect(en.phraseText(en.eventPhrase(o("SOLAR-O1", null)), "x")).toBe("unlinked it from objective SOLAR-O1");
  });

  it("phrases the other event types", () => {
    const o = (type: "subtask_done" | "subtask_added" | "reverted" | "triaged", text: string | null): FeedCardEvent => ({
      ...base,
      kind: "other",
      type,
      text,
    });
    expect(say(o("subtask_done", "Focar o PLAY"))).toBe("concluiu a subtarefa Focar o PLAY");
    expect(say(o("subtask_added", null))).toBe("adicionou uma subtarefa");
    expect(say(o("reverted", null))).toBe("desfez um registro");
    expect(say(o("triaged", null))).toBe("fez a triagem");
  });

  it("gives the card page detail lines", () => {
    expect(eventDetail({ ...base, kind: "waiting", waiting_for: "revisão do Google Play", recheck_on: "2026-11-10" })).toBe(
      "revisão do Google Play. Olhar de novo ter, 10 nov.",
    );
    expect(eventDetail({ ...base, kind: "discarded", reason: "Não precisa" })).toBe("Motivo: Não precisa.");
    expect(eventDetail({ ...base, kind: "done", evidence: "https://x.dev/a", size: "small" })).toBeNull();
    expect(eventDetail({ ...base, kind: "done", evidence: "Publicado", size: "small" })).toBe("Publicado.");
  });
});

describe("fact, summary and dates", () => {
  it("writes the fact line after the status word", () => {
    const card = (fact: Parameters<typeof factText>[0]["fact"]) => ({ fact, outcome: "doing" as const, request: null });
    expect(factText(card({ kind: "waiting", waiting_for: "assinaturas do Safe de lock (3 de 6)", recheck_on: "2026-11-13" }))).toBe(
      "assinaturas do Safe de lock (3 de 6). Olhar de novo sex, 13 nov.",
    );
    expect(factText(card({ kind: "done_when", text: "a prévia estiver exportada" }))).toBe(
      "Pronto quando a prévia estiver exportada.",
    );
    expect(factText(card({ kind: "update", text: "CI verde." }))).toBe("CI verde.");
    expect(factText(card(null))).toBeNull();
  });

  it("summarizes outcomes in words, in the mock's order", () => {
    expect(
      summaryText({ waiting: 1, request: 1, doing: 2, todo: 0, done: 0, discarded: 0, inbox: 0 }),
    ).toBe("1 aguardando, 1 pedido, 2 em andamento");
    expect(summaryText({ waiting: 0, request: 0, doing: 1, todo: 0, done: 2, discarded: 0, inbox: 0 })).toBe(
      "1 em andamento, 2 feitos",
    );
  });

  it("formats days and times in the timezone", () => {
    expect(longDate("2026-11-11")).toBe("quarta-feira, 11 de novembro");
    expect(shortDate("2026-11-13")).toBe("sex, 13 nov");
    expect(rangeText("2026-11-09", "2026-11-11")).toBe("9 a 11 de novembro");
    expect(rangeText("2026-10-26", "2026-11-01")).toBe("26 de outubro a 1 de novembro");
    expect(whenText("2026-11-11T19:48:00.000Z", "America/Sao_Paulo", false)).toBe("16:48");
    expect(whenText("2026-11-11T02:30:00.000Z", "America/Sao_Paulo", true)).toBe("ter 23:30");
    expect(askedText("2026-11-11T17:20:00.000Z", "America/Sao_Paulo", "2026-11-11")).toBe("hoje às 14:20");
    expect(askedText("2026-11-10T17:20:00.000Z", "America/Sao_Paulo", "2026-11-11")).toBe("ontem às 14:20");
    expect(askedText("2026-11-09T17:20:00.000Z", "America/Sao_Paulo", "2026-11-11")).toBe("em seg, 9 nov");
  });

  it("words live state", () => {
    expect(overdueText(0)).toBe("espera vence hoje");
    expect(overdueText(1)).toBe("espera venceu ontem");
    expect(overdueText(3)).toBe("espera venceu há 3 dias");
    expect(staleText(1)).toBe("parado há 1 dia útil");
    expect(staleText(4)).toBe("parado há 4 dias úteis");
    expect(recheckRelative("2026-11-13", "2026-11-11")).toEqual({ text: "em 2 dias", overdue: false });
    expect(recheckRelative("2026-11-10", "2026-11-11")).toEqual({ text: "venceu ontem", overdue: true });
  });
});

describe("link names and initials", () => {
  it("names a chip by kind, label and URL", () => {
    expect(
      linkName({ kind: "pull_request", label: "portal #316", url: "https://github.com/solar-co/portal/pull/316", evidence: true }),
    ).toBe("Evidência: Pull request portal #316, github.com/solar-co/portal/pull/316");
    expect(linkName({ kind: "sheet", label: "Planilha do Google", url: "https://docs.google.com/spreadsheets/d/x", evidence: false })).toBe(
      "Planilha do Google, docs.google.com/spreadsheets/d/x",
    );
  });

  it("makes two initials", () => {
    expect(initials("Rodrigo Fontes")).toBe("RF");
    expect(initials("xvito")).toBe("XV");
  });
});

describe("events told late", () => {
  const tz = "America/Sao_Paulo";
  const live = { at: "2026-11-13T19:48:00.000Z", on: "2026-11-13" }; // Friday 16:48 local
  const late = { at: "2026-11-14T12:10:00.000Z", on: "2026-11-13" }; // told on Saturday

  it("shows the time when recorded the day it happened", () => {
    expect(eventTime(live, tz, false)).toBe("16:48");
    expect(eventTime(live, tz, true)).toBe("sex 16:48");
    expect(recordedLateText(live, tz)).toBeNull();
  });

  it("shows the day it happened and when it was recorded when told late", () => {
    expect(eventTime(late, tz, false)).toBe("13/11");
    expect(eventTime(late, tz, true)).toBe("sex 13/11");
    expect(recordedLateText(late, tz)).toBe("registrado em 14/11");
  });
});

describe("timeline words", () => {
  it("heads days as Hoje, Ontem, then weekday and date", () => {
    expect(dayHeading("2026-11-14", "2026-11-14")).toBe("Hoje");
    expect(dayHeading("2026-11-13", "2026-11-14")).toBe("Ontem");
    expect(dayHeading("2026-11-12", "2026-11-14")).toBe("quinta, 12/11");
    expect(dayHeading("2026-11-09", "2026-11-14")).toBe("segunda, 09/11");
  });

  it("counts events", () => {
    expect(eventsText(1)).toBe("1 evento");
    expect(eventsText(0)).toBe("0 eventos");
  });
});

describe("English words", () => {
  const en = feedWords("en");
  const sayEn = (e: FeedCardEvent, viewer = "ralfdev", people: Person[] = []) =>
    en.phraseText(en.eventPhrase(e, (h) => people.find((x) => x.handle === h) ?? null), viewer);

  it("has the same keys as PT-BR", () => {
    const pt = feedWords("pt");
    expect(Object.keys(en).sort()).toEqual(Object.keys(pt).sort());
    expect(Object.keys(en.tag).sort()).toEqual(Object.keys(pt.tag).sort());
  });

  it("phrases events and the viewer as you", () => {
    expect(sayEn({ ...base, kind: "waiting", waiting_for: "x", recheck_on: "2026-11-13" })).toBe("put it on hold");
    expect(sayEn({ ...base, kind: "moved", from: "doing", to: "todo" })).toBe("moved it to To do");
    expect(sayEn({ ...base, kind: "started", from: "todo", done_when: "the sheet is covered." })).toBe(
      "started. Done when the sheet is covered",
    );
    const req: FeedCardEvent = { ...base, kind: "requested", to: p("rfontes", "Rodrigo Fontes"), status: "todo" };
    expect(sayEn(req)).toBe("asked Rodrigo Fontes");
    expect(sayEn(req, "rfontes")).toBe("asked you");
    const due: FeedCardEvent = { ...base, kind: "field_changed", field: "due_on", before: null, after: "2026-11-20" };
    expect(sayEn(due)).toBe("changed the due date to Fri, Nov 20");
  });

  it("formats dates, waits and live state", () => {
    expect(en.longDate("2026-11-11")).toBe("Wednesday, November 11");
    expect(en.shortDate("2026-11-13")).toBe("Fri, Nov 13");
    expect(en.rangeText("2026-11-09", "2026-11-11")).toBe("November 9 to 11");
    expect(en.rangeText("2026-10-26", "2026-11-01")).toBe("October 26 to November 1");
    expect(en.dayHeading("2026-11-12", "2026-11-14")).toBe("Thursday, Nov 12");
    expect(en.askedText("2026-11-11T17:20:00.000Z", "America/Sao_Paulo", "2026-11-11")).toBe("today at 14:20");
    expect(en.staleText(1)).toBe("idle for 1 business day");
    expect(en.overdueText(3)).toBe("wait overdue by 3 days");
    expect(en.recheckRelative("2026-11-13", "2026-11-11")).toEqual({ text: "in 2 days", overdue: false });
    expect(en.eventDetail({ ...base, kind: "discarded", reason: "Not needed" })).toBe("Reason: Not needed.");
    expect(en.factText({ fact: { kind: "waiting", waiting_for: "signatures", recheck_on: "2026-11-13" }, outcome: "waiting", request: null })).toBe(
      "signatures. Check again Fri, Nov 13.",
    );
    expect(en.summaryText({ waiting: 1, request: 2, doing: 0, todo: 0, done: 1, discarded: 0, inbox: 0 })).toBe(
      "1 waiting, 2 requests, 1 done",
    );
    expect(en.recordedLateText({ at: "2026-11-14T12:10:00.000Z", on: "2026-11-13" }, "America/Sao_Paulo")).toBe(
      "recorded on Nov 14",
    );
  });

  it("words describeLink's fixed chip labels in English", () => {
    expect(en.chipText({ kind: "sheet", label: "Planilha do Google" })).toEqual({ label: "Google Sheet" });
    expect(en.chipText({ kind: "video", label: "Vídeo no YouTube" })).toEqual({ label: "Video on YouTube" });
    expect(en.chipText({ kind: "social", label: "Reel no Instagram" })).toEqual({ label: "Reel on Instagram" });
    expect(en.chipText({ kind: "pull_request_files", label: "portal #3", sub: "arquivos" })).toEqual({
      label: "portal #3",
      sub: "files",
    });
    expect(en.linkName({ kind: "folder", label: "Pasta no Drive", url: "https://drive.google.com/x", evidence: false })).toBe(
      "Drive folder, drive.google.com/x",
    );
  });

  it("names link chips in English", () => {
    expect(en.linkName({ kind: "pull_request", label: "portal #316", url: "https://github.com/a/b/pull/316", evidence: true })).toBe(
      "Evidence: Pull request portal #316, github.com/a/b/pull/316",
    );
  });
});
