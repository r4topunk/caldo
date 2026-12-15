/**
 * Pure formatting for feed rows. Safe on server and client. `relativeTime` takes the locale; the
 * event-type labels below are PT-BR and only used by tests (the timeline uses words.ts).
 */
import type { CardEventType, FeedEvent } from "@/contracts";
import { SIZE_LABELS, type Size } from "@/domain/size";
import { STATUS_LABELS, type Status } from "@/domain/status";
import { LOCALE_TAGS, type Locale } from "@/i18n/locale";

export const EVENT_TYPE_LABELS: Record<CardEventType, string> = {
  created: "Criado",
  update: "Atualização",
  status_changed: "Status alterado",
  field_changed: "Campo alterado",
  subtask_added: "Subtarefa adicionada",
  subtask_done: "Subtarefa concluída",
  waiting_opened: "Em aguardo",
  waiting_closed: "Saiu do aguardo",
  done: "Concluído",
  discarded: "Descartado",
  reopened: "Reaberto",
  reverted: "Desfeito",
  triaged: "Triado",
};

export const FIELD_LABELS: Record<string, string> = {
  title: "título",
  definition: "definição",
  done_when: "critério de pronto",
  owner: "dono",
  requester: "solicitante",
  due_on: "prazo",
  start_on: "início",
  priority: "prioridade",
  objective: "objetivo",
};

function statusLabel(value: unknown): string | null {
  return typeof value === "string" && value in STATUS_LABELS ? STATUS_LABELS[value as Status] : null;
}

/** One-line detail derived from the event data (status transition, changed field, size). */
export function eventDetail(event: Pick<FeedEvent, "type" | "data">): string | null {
  const data = event.data ?? {};
  if (event.type === "field_changed" && typeof data.field === "string") {
    return `Alterou ${FIELD_LABELS[data.field] ?? data.field}`;
  }
  const from = statusLabel(data.from);
  const to = statusLabel(data.to);
  const parts: string[] = [];
  if (from && to) parts.push(`${from} → ${to}`);
  else if (to && event.type !== "created") parts.push(to);
  if (typeof data.size === "string" && data.size in SIZE_LABELS) {
    parts.push(`tamanho ${SIZE_LABELS[data.size as Size].toLowerCase()}`);
  }
  if (event.type === "waiting_opened" && typeof data.waiting_for === "string") {
    parts.push(`aguardando: ${data.waiting_for}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

/** "há 5 minutos", "agora" ("5 minutes ago", "now"). `now` is passed in so server and client stay deterministic. */
export function relativeTime(iso: string, now: Date, locale: Locale): string {
  const seconds = Math.round((new Date(iso).getTime() - now.getTime()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return locale === "en" ? "now" : "agora";
  const rtf = new Intl.RelativeTimeFormat(LOCALE_TAGS[locale], { numeric: "auto" });
  for (const [unit, size] of UNITS) {
    if (abs >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return rtf.format(Math.round(seconds / 60), "minute");
}

/** Absolute timestamp for the tooltip, in the given timezone. */
export function absoluteTime(iso: string, timeZone = "America/Sao_Paulo"): string {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone,
  }).format(new Date(iso));
}

/** Only http(s) links are rendered as anchors. */
export function safeHref(link: string | null): string | null {
  if (!link) return null;
  try {
    const url = new URL(link);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** /feed URL with the given filters (empty values dropped). */
export function feedHref(filters: { project?: string; person?: string }): string {
  const params = new URLSearchParams();
  if (filters.project) params.set("project", filters.project);
  if (filters.person) params.set("person", filters.person);
  const qs = params.toString();
  return qs ? `/feed?${qs}` : "/feed";
}
