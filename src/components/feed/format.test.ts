import { describe, expect, it } from "vitest";
import { CARD_EVENT_TYPES } from "@/contracts";
import { EVENT_TYPE_LABELS, eventDetail, feedHref, relativeTime, safeHref } from "./format";

const NOW = new Date("2026-11-10T13:00:00.000Z");

describe("feed format", () => {
  it("has a PT-BR label for every event type", () => {
    for (const type of CARD_EVENT_TYPES) expect(EVENT_TYPE_LABELS[type]).toBeTruthy();
  });

  it("formats relative time", () => {
    expect(relativeTime("2026-11-10T12:59:50.000Z", NOW, "pt")).toBe("agora");
    expect(relativeTime("2026-11-10T12:55:00.000Z", NOW, "pt")).toBe("há 5 minutos");
    expect(relativeTime("2026-11-10T10:00:00.000Z", NOW, "pt")).toBe("há 3 horas");
    expect(relativeTime("2026-11-09T13:00:00.000Z", NOW, "pt")).toBe("ontem");
  });

  it("formats relative time in English", () => {
    expect(relativeTime("2026-11-10T12:59:50.000Z", NOW, "en")).toBe("now");
    expect(relativeTime("2026-11-10T12:55:00.000Z", NOW, "en")).toBe("5 minutes ago");
    expect(relativeTime("2026-11-09T13:00:00.000Z", NOW, "en")).toBe("yesterday");
  });

  it("describes status and field changes", () => {
    expect(eventDetail({ type: "status_changed", data: { from: "todo", to: "doing" } })).toBe(
      "A fazer → Fazendo",
    );
    expect(eventDetail({ type: "done", data: { from: "doing", to: "done", size: "small" } })).toBe(
      "Fazendo → Feito · tamanho pequena",
    );
    expect(eventDetail({ type: "field_changed", data: { field: "due_on" } })).toBe("Alterou prazo");
    expect(eventDetail({ type: "update", data: null })).toBeNull();
  });

  it("only links http(s)", () => {
    expect(safeHref("https://github.com/x/y/pull/1")).toBe("https://github.com/x/y/pull/1");
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref(null)).toBeNull();
  });

  it("builds filter URLs", () => {
    expect(feedHref({})).toBe("/feed");
    expect(feedHref({ project: "solar", person: "ralf" })).toBe("/feed?project=solar&person=ralf");
  });
});
