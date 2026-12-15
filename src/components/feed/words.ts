/**
 * Words of the feed and the card page (docs/ui/ds/feed-v2.html), in PT-BR and English: status and
 * summary words, dates and times in the organization timezone, the one-line fact of a card, event
 * phrases and the accessible names of link chips. `feedWords(locale)` gives one language; the
 * helpers that carry no words are plain exports. Pure: safe on server and client.
 */
import type {
  ActivityPeriod,
  ActivityType,
  FeedCard,
  FeedCardEvent,
  LinkChip,
  Outcome,
  Person,
} from "@/contracts";
import type { LinkKind } from "@/domain/link";
import type { Size } from "@/domain/size";
import type { Status } from "@/domain/status";
import type { Locale } from "@/i18n/locale";
import type { Family } from "./activity-moments";

// ---------------------------------------------------------------- language-free helpers

function parts(day: string): { y: number; m: number; d: number; weekday: number } {
  const [y, m, d] = day.split("-").map(Number);
  return { y, m, d, weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

/** Local `YYYY-MM-DD` and `HH:MM` of an instant in a timezone. */
export function localParts(iso: string, timeZone: string): { day: string; time: string } {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (t: string) => f.find((p) => p.type === t)?.value ?? "";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

/** Whole calendar days from `from` to `to` (both `YYYY-MM-DD`), negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const a = parts(from);
  const b = parts(to);
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000);
}

/** Day the event was recorded, when later than the day it happened (told late); else null. */
function recordedLaterDay(e: Pick<FeedCardEvent, "at" | "on">, timeZone: string): string | null {
  const { day } = localParts(e.at, timeZone);
  return day !== e.on ? day : null;
}

/** Ends a sentence with a period unless it already ends with punctuation. */
export function sentence(text: string): string {
  const t = text.trim();
  return /[.!?…:]$/.test(t) ? t : `${t}.`;
}

/** Only http(s) URLs become anchors. */
export function safeUrl(url: string): string | null {
  try {
    const u = new URL(url.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** A phrase is text with people in it (a person renders as a name or "você" / "you"). */
export type PhrasePart = string | { person: Person };

const DAY_FIELDS = new Set(["due_on", "start_on"]);
const PERSON_FIELDS = new Set(["owner", "requester"]);
const LONG_FIELDS = new Set(["definition", "done_when"]);
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isUrl = (v: string | null) => !!v && /^https?:\/\//i.test(v.trim());
const pad2 = (n: number) => String(n).padStart(2, "0");

const SUMMARY_ORDER: Outcome[] = ["waiting", "request", "doing", "todo", "done", "discarded", "inbox"];

const one = (n: number, singular: string, plural: string) => `${n} ${n === 1 ? singular : plural}`;

/**
 * Builds the field-change phrase from a language's words: `name` of the field, then
 * "removed X" / "changed X" / "changed X to <value>".
 */
function fieldPhraseWith(
  e: Extract<FeedCardEvent, { kind: "field_changed" }>,
  personOf: (handle: string) => Person | null,
  words: {
    name: (field: string) => string;
    removed: (name: string) => string;
    changed: (name: string) => string;
    changedTo: (name: string) => string;
    day: (day: string) => string;
    linkedTo: (objectiveRef: string) => string;
    unlinkedFrom: (objectiveRef: string | null) => string;
  },
): PhrasePart[] {
  const name = words.name(e.field);
  const after = e.after;
  // Objectives are stored as refs (SOLAR-O1): "ligou ao objetivo SOLAR-O1" / "desligou do objetivo SOLAR-O1".
  if (e.field === "objective") {
    if (typeof after === "string" && after !== "") return [words.linkedTo(after)];
    return [words.unlinkedFrom(typeof e.before === "string" && e.before !== "" ? e.before : null)];
  }
  if (after === null || after === "") return [words.removed(name)];
  if (LONG_FIELDS.has(e.field)) return [words.changed(name)];
  if (PERSON_FIELDS.has(e.field) && typeof after === "string") {
    const p = personOf(after);
    return [words.changedTo(name), p ? { person: p } : after];
  }
  if (e.field === "co_owners" && typeof after === "string") {
    const people = after.split(", ").flatMap((h, i): PhrasePart[] => {
      const p = personOf(h);
      return [...(i > 0 ? [", "] : []), p ? { person: p } : h];
    });
    return [words.changedTo(name), ...people];
  }
  if (DAY_FIELDS.has(e.field) && isDay(after)) return [`${words.changedTo(name)}${words.day(after)}`];
  return [`${words.changedTo(name)}${String(after)}`];
}

type ChipText = Pick<LinkChip, "kind" | "label" | "sub">;

/**
 * English for the fixed words describeLink (domain/link.ts) puts in chip labels, which arrive in
 * PT-BR from the API: "Planilha do Google", "Vídeo no YouTube", "Post no X", sub "arquivos".
 */
function chipTextEn(chip: ChipText): { label: string; sub?: string } {
  const fixed: Partial<Record<LinkKind, string>> = {
    sheet: "Google Sheet",
    document: "Google Doc",
    presentation: "Google Slides",
    folder: "Drive folder",
  };
  let label = fixed[chip.kind] ?? chip.label;
  if (chip.kind === "design" && label === "Arquivo no Figma") label = "Figma file";
  if (chip.kind === "video") label = label.replace(/^Vídeo no /, "Video on ");
  if (chip.kind === "social") label = label.replace(/^(Reel|Post) no /, "$1 on ");
  const sub = chip.kind === "pull_request_files" && chip.sub === "arquivos" ? "files" : chip.sub;
  return { label, ...(sub ? { sub } : {}) };
}

function splitBy(chip: Pick<LinkChip, "kind" | "label" | "sub" | "url">, kind: string | undefined): string {
  const text = [kind, chip.label, chip.sub].filter(Boolean).join(" ");
  const bare = chip.url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
  return `${text}, ${bare}`;
}

// ---------------------------------------------------------------- PT-BR

const PT_STATUS: Record<Status, string> = {
  inbox: "Entrada",
  todo: "A fazer",
  doing: "Fazendo",
  waiting: "Aguardando",
  done: "Feito",
  discarded: "Descartado",
};
const PT_WEEKDAYS_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const PT_WEEKDAYS_LONG = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const PT_WEEKDAYS_DAY = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const PT_MONTHS_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const PT_MONTHS_LONG = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const PT_SUMMARY: Record<Outcome, [string, string]> = {
  waiting: ["aguardando", "aguardando"],
  doing: ["em andamento", "em andamento"],
  done: ["feito", "feitos"],
  request: ["pedido", "pedidos"],
  todo: ["a fazer", "a fazer"],
  discarded: ["descartado", "descartados"],
  inbox: ["na entrada", "na entrada"],
};
const PT_FIELDS: Record<string, string> = {
  title: "o título",
  definition: "a definição",
  done_when: "o critério de pronto",
  owner: "o dono",
  co_owners: "os co-responsáveis",
  requester: "quem pediu",
  due_on: "o prazo",
  start_on: "o início",
  priority: "a prioridade",
  workstream: "a frente",
  objective: "o objetivo",
};
const PT_KINDS: Partial<Record<LinkKind, string>> = {
  pull_request: "Pull request",
  pull_request_files: "Pull request",
  issue: "Issue",
  workflow_run: "Execução do GitHub Actions",
  commit: "Commit",
  file: "Arquivo",
  repository: "Repositório",
  design: "Arquivo",
  image: "Imagem",
  site: "Site",
};

const ptDayMonthNumeric = (day: string) => {
  const p = parts(day);
  return `${pad2(p.d)}/${pad2(p.m)}`;
};
const ptShortDate = (day: string) => {
  const p = parts(day);
  return `${PT_WEEKDAYS_SHORT[p.weekday]}, ${p.d} ${PT_MONTHS_SHORT[p.m - 1]}`;
};
const ptLongDate = (day: string) => {
  const p = parts(day);
  return `${PT_WEEKDAYS_LONG[p.weekday]}, ${p.d} de ${PT_MONTHS_LONG[p.m - 1]}`;
};
const ptWhen = (iso: string, timeZone: string, withDay: boolean) => {
  const { day, time } = localParts(iso, timeZone);
  return withDay ? `${PT_WEEKDAYS_SHORT[parts(day).weekday]} ${time}` : time;
};
const ptWaitSentence = (waitingFor: string | null, recheckOn: string | null) => {
  const what = waitingFor?.trim() ? sentence(waitingFor) : "";
  const when = recheckOn ? `Olhar de novo ${ptShortDate(recheckOn)}.` : "";
  return [what, when].filter(Boolean).join(" ");
};

const pt = {
  locale: "pt" as Locale,
  you: "você",
  /** Status labels of the UI (STATUS_LABELS in domain/status.ts only feeds the PT-BR event detail in format.ts). */
  status: PT_STATUS,
  outcome: { ...PT_STATUS, request: "Pedido" } as Record<Outcome, string>,
  size: { small: "Pequena", medium: "Média", large: "Grande" } as Record<Size, string>,

  /** "1 aguardando, 1 pedido, 2 em andamento": counts in words, zeros left out. */
  summaryText(summary: Record<Outcome, number>): string {
    return SUMMARY_ORDER.filter((k) => summary[k] > 0)
      .map((k) => `${summary[k]} ${PT_SUMMARY[k][summary[k] > 1 ? 1 : 0]}`)
      .join(", ");
  },

  /** "sex, 13 nov" (a `YYYY-MM-DD` day). */
  shortDate: ptShortDate,
  /** "quarta-feira, 11 de novembro". */
  longDate: ptLongDate,
  /** "quinta, 12 de novembro": the long date without "-feira". */
  dayTitle: (day: string) => ptLongDate(day).replace("-feira", ""),
  /** "16 nov". */
  dayMonth: (day: string) => {
    const p = parts(day);
    return `${p.d} ${PT_MONTHS_SHORT[p.m - 1]}`;
  },
  /** "9 a 11 de novembro", "30 de outubro a 1 de novembro", "9 de novembro". */
  rangeText(from: string, to: string): string {
    const a = parts(from);
    const b = parts(to);
    if (from === to) return `${b.d} de ${PT_MONTHS_LONG[b.m - 1]}`;
    if (a.m === b.m && a.y === b.y) return `${a.d} a ${b.d} de ${PT_MONTHS_LONG[b.m - 1]}`;
    return `${a.d} de ${PT_MONTHS_LONG[a.m - 1]} a ${b.d} de ${PT_MONTHS_LONG[b.m - 1]}`;
  },
  /** "16:48" for a day, "qua 16:48" for a week: the day abbreviation precedes the time. */
  whenText: ptWhen,
  /** "13/11" (a `YYYY-MM-DD` day). */
  dayMonthNumeric: ptDayMonthNumeric,
  /**
   * Time column of an event: "16:48" ("qua 16:48" for a week). Told late, the recording time says
   * nothing about the work, so it shows the day it happened instead: "13/11" ("sex 13/11").
   */
  eventTime(e: Pick<FeedCardEvent, "at" | "on">, timeZone: string, withDay: boolean): string {
    if (!recordedLaterDay(e, timeZone)) return ptWhen(e.at, timeZone, withDay);
    const day = ptDayMonthNumeric(e.on);
    return withDay ? `${PT_WEEKDAYS_SHORT[parts(e.on).weekday]} ${day}` : day;
  },
  /** "registrado em 14/11" when the event was told on a later day than it happened, else null. */
  recordedLateText(e: Pick<FeedCardEvent, "at" | "on">, timeZone: string): string | null {
    const day = recordedLaterDay(e, timeZone);
    return day ? `registrado em ${ptDayMonthNumeric(day)}` : null;
  },
  /** Day heading of the timeline: "Hoje", "Ontem", then "sexta, 13/11". */
  dayHeading(day: string, today: string): string {
    const ago = daysBetween(day, today);
    if (ago === 0) return "Hoje";
    if (ago === 1) return "Ontem";
    return `${PT_WEEKDAYS_DAY[parts(day).weekday]}, ${ptDayMonthNumeric(day)}`;
  },
  /** "quinta, 19/11": the date beside a day heading. */
  dayDate: (day: string) => `${PT_WEEKDAYS_DAY[parts(day).weekday]}, ${ptDayMonthNumeric(day)}`,
  /** Card page day heading: "Hoje" / "Ontem" / "Quarta-feira", then the long date. */
  cardDayHeading(day: string, today: string): { label: string; date: string } {
    const ago = daysBetween(day, today);
    const long = ptLongDate(day);
    const [weekday, date] = long.split(", ");
    if (ago === 0) return { label: "Hoje", date: long };
    if (ago === 1) return { label: "Ontem", date: long };
    return { label: weekday.charAt(0).toUpperCase() + weekday.slice(1), date };
  },
  /** "hoje, 10:30", "ontem, 10:30", "ter, 10 nov, 10:30". */
  dayTime(iso: string, timezone: string, today: string): string {
    const { day, time } = localParts(iso, timezone);
    const ago = daysBetween(day, today);
    return `${ago === 0 ? "hoje" : ago === 1 ? "ontem" : ptShortDate(day)}, ${time}`;
  },
  /** "hoje às 14:20", "ontem às 09:12", "em seg, 9 nov". */
  askedText(iso: string, timeZone: string, today: string): string {
    const { day, time } = localParts(iso, timeZone);
    const ago = daysBetween(day, today);
    if (ago === 0) return `hoje às ${time}`;
    if (ago === 1) return `ontem às ${time}`;
    return `em ${ptShortDate(day)}`;
  },
  /** Alert chip of an overdue wait (live state). */
  overdueText(daysOverdue: number): string {
    if (daysOverdue <= 0) return "espera vence hoje";
    if (daysOverdue === 1) return "espera venceu ontem";
    return `espera venceu há ${daysOverdue} dias`;
  },
  /** Overdue wait chip, short: "vence hoje", "venceu ontem", "venceu há 2 dias". */
  overdueShort(daysOverdue: number): string {
    if (daysOverdue <= 0) return "vence hoje";
    if (daysOverdue === 1) return "venceu ontem";
    return `venceu há ${daysOverdue} dias`;
  },
  /** Alert words of a stale card (live state). */
  staleText: (days: number) => `parado há ${days} ${days === 1 ? "dia útil" : "dias úteis"}`,
  /** Stale meta of a doing row: "4 dias úteis". */
  idleText: (days: number) => one(days, "dia útil", "dias úteis"),
  /** Live distance to a recheck day on the card page: "hoje", "em 2 dias", "venceu ontem". */
  recheckRelative(recheckOn: string, today: string): { text: string; overdue: boolean } {
    const n = daysBetween(today, recheckOn);
    if (n === 0) return { text: "hoje", overdue: false };
    if (n === 1) return { text: "amanhã", overdue: false };
    if (n > 1) return { text: `em ${n} dias`, overdue: false };
    if (n === -1) return { text: "venceu ontem", overdue: true };
    return { text: `venceu há ${-n} dias`, overdue: true };
  },

  period: { today: "Hoje", "7d": "7 dias", "30d": "30 dias" } as Record<ActivityPeriod, string>,
  /** "nos últimos 7 dias": the period inside a sentence. */
  periodPhrase: { today: "hoje", "7d": "nos últimos 7 dias", "30d": "nos últimos 30 dias" } as Record<ActivityPeriod, string>,
  activityType: {
    update: "Avanços",
    status: "Mudanças de status",
    done: "Concluídos",
    created: "Cards novos",
    discarded: "Descartados",
    other: "Outros",
  } as Record<ActivityType, string>,
  /** "1 momento", "12 momentos". */
  momentsText: (n: number) => one(n, "momento", "momentos"),
  /** "1 evento", "12 eventos". */
  eventsText: (n: number) => one(n, "evento", "eventos"),
  /** Words of a day summary count, singular and plural: "5 concluídos", "1 começou". */
  familySummary: {
    done: ["concluído", "concluídos"],
    doing: ["começou", "começaram"],
    wait: ["em espera", "em espera"],
    req: ["pedido", "pedidos"],
    neutral: ["registro ou edição", "registros e edições"],
  } as Record<Family, [string, string]>,
  /** Tag words of a moment (activity-moments.ts). */
  tag: {
    done: "Concluiu",
    recordedDone: "Feito",
    discarded: "Descartou",
    waiting: "Em espera",
    waitingClosed: "Saiu da espera",
    reopened: "Reabriu",
    started: "Começou",
    edited: "Editou",
    request: "Pedido",
    update: "Registro",
    created: "Novo card",
  },
  /** "+2 registros antes". */
  earlierText: (n: number) => `+${one(n, "registro", "registros")} antes`,
  /** "5 cards novos". */
  burstText: (n: number) => `${n} cards novos`,
  /** "2 para você". */
  forYouText: (n: number) => `${n} para você`,

  /** The wait as one sentence: "assinaturas (3 de 6). Olhar de novo sex, 13 nov." */
  waitSentence: ptWaitSentence,
  /** "Pronto quando a tela cobre a sheet." */
  doneWhenText: (text: string) => `Pronto quando ${text}`,
  /**
   * The fact line under a card title: the status word, then its text. Null for a bare card (no fact,
   * no request): the status word then leads the chip row.
   */
  factText(card: Pick<FeedCard, "fact" | "outcome" | "request">): string | null {
    const f = card.fact;
    if (!f) return null;
    switch (f.kind) {
      case "waiting":
        return ptWaitSentence(f.waiting_for, f.recheck_on);
      case "done_when":
        return `Pronto quando ${sentence(f.text)}`;
      case "discarded":
        return sentence(f.reason);
      case "evidence":
      case "update":
        return sentence(f.text);
    }
  },

  /**
   * What the actor did, in the past tense, without the actor and without `via` (the line adds both):
   * "pôs em espera", "começou", "concluiu", "pediu para <pessoa>"…
   */
  eventPhrase(e: FeedCardEvent, personOf: (handle: string) => Person | null = () => null): PhrasePart[] {
    switch (e.kind) {
      case "requested":
        return ["pediu para ", { person: e.to }];
      case "created":
        return ["criou o card"];
      case "recorded_done":
        return ["registrou como feito"];
      case "started":
        return [e.done_when ? `começou. Pronto quando ${e.done_when.trim().replace(/\.$/, "")}` : "começou"];
      case "waiting":
        return ["pôs em espera"];
      case "waiting_closed":
        return ["encerrou a espera"];
      case "moved":
        return [e.to ? `moveu para ${PT_STATUS[e.to]}` : "mudou o status"];
      case "reopened":
        return [e.to ? `reabriu em ${PT_STATUS[e.to]}` : "reabriu"];
      case "done":
        return ["concluiu"];
      case "discarded":
        return ["descartou"];
      case "update":
        return ["registrou uma atualização"];
      case "field_changed":
        return fieldPhraseWith(e, personOf, {
          name: (f) => PT_FIELDS[f] ?? `o campo ${f}`,
          removed: (n) => `tirou ${n}`,
          changed: (n) => `mudou ${n}`,
          changedTo: (n) => `mudou ${n} para `,
          day: ptShortDate,
          linkedTo: (ref) => `ligou ao objetivo ${ref}`,
          unlinkedFrom: (ref) => (ref ? `desligou do objetivo ${ref}` : "tirou o objetivo"),
        });
      case "other":
        switch (e.type) {
          case "subtask_done":
            return [e.text ? `concluiu a subtarefa ${e.text}` : "concluiu uma subtarefa"];
          case "subtask_added":
            return [e.text ? `adicionou a subtarefa ${e.text}` : "adicionou uma subtarefa"];
          case "reverted":
            return ["desfez um registro"];
          case "triaged":
            return ["fez a triagem"];
          default:
            return ["registrou uma mudança"];
        }
    }
  },
  /** The phrase as plain text, the viewer as "você" (tests, accessible names). */
  phraseText(phrase: PhrasePart[], viewerHandle: string): string {
    return phrase
      .map((p) => (typeof p === "string" ? p : p.person.handle === viewerHandle ? "você" : p.person.name))
      .join("");
  },
  /** Text that belongs under an event on the card page (the feed's expanded list omits it). */
  eventDetail(e: FeedCardEvent): string | null {
    switch (e.kind) {
      case "waiting":
        return ptWaitSentence(e.waiting_for, e.recheck_on) || null;
      case "discarded":
        return e.reason ? `Motivo: ${sentence(e.reason)}` : null;
      case "update":
        return e.text;
      case "done":
      case "recorded_done":
        return e.evidence && !isUrl(e.evidence) ? sentence(e.evidence) : null;
      default:
        return null;
    }
  },
  /** The chip's label and second part as shown (describeLink writes them in PT-BR). */
  chipText: (chip: ChipText): { label: string; sub?: string } => ({ label: chip.label, ...(chip.sub ? { sub: chip.sub } : {}) }),
  /** "Evidência: Pull request portal #316, github.com/solar-co/portal/pull/316". */
  linkName(chip: Pick<LinkChip, "kind" | "label" | "sub" | "url" | "evidence">): string {
    return `${chip.evidence ? "Evidência: " : ""}${splitBy(chip, PT_KINDS[chip.kind])}`;
  },
};

export type FeedWords = typeof pt;

// ---------------------------------------------------------------- English

const EN_STATUS: Record<Status, string> = {
  inbox: "Inbox",
  todo: "To do",
  doing: "Doing",
  waiting: "Waiting",
  done: "Done",
  discarded: "Discarded",
};
const EN_WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const EN_WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const EN_MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const EN_MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const EN_SUMMARY: Record<Outcome, [string, string]> = {
  waiting: ["waiting", "waiting"],
  doing: ["in progress", "in progress"],
  done: ["done", "done"],
  request: ["request", "requests"],
  todo: ["to do", "to do"],
  discarded: ["discarded", "discarded"],
  inbox: ["in the inbox", "in the inbox"],
};
const EN_FIELDS: Record<string, string> = {
  title: "the title",
  definition: "the definition",
  done_when: "the done criteria",
  owner: "the owner",
  co_owners: "the co-owners",
  requester: "the requester",
  due_on: "the due date",
  start_on: "the start date",
  priority: "the priority",
  workstream: "the workstream",
  objective: "the objective",
};
const EN_KINDS: Partial<Record<LinkKind, string>> = {
  pull_request: "Pull request",
  pull_request_files: "Pull request",
  issue: "Issue",
  workflow_run: "GitHub Actions run",
  commit: "Commit",
  file: "File",
  repository: "Repository",
  design: "File",
  image: "Image",
  site: "Site",
};

/** "Nov 13": English has no unambiguous numeric day/month. */
const enDayMonth = (day: string) => {
  const p = parts(day);
  return `${EN_MONTHS_SHORT[p.m - 1]} ${p.d}`;
};
const enShortDate = (day: string) => `${EN_WEEKDAYS_SHORT[parts(day).weekday]}, ${enDayMonth(day)}`;
const enLongDate = (day: string) => {
  const p = parts(day);
  return `${EN_WEEKDAYS_LONG[p.weekday]}, ${EN_MONTHS_LONG[p.m - 1]} ${p.d}`;
};
const enWhen = (iso: string, timeZone: string, withDay: boolean) => {
  const { day, time } = localParts(iso, timeZone);
  return withDay ? `${EN_WEEKDAYS_SHORT[parts(day).weekday]} ${time}` : time;
};
const enWaitSentence = (waitingFor: string | null, recheckOn: string | null) => {
  const what = waitingFor?.trim() ? sentence(waitingFor) : "";
  const when = recheckOn ? `Check again ${enShortDate(recheckOn)}.` : "";
  return [what, when].filter(Boolean).join(" ");
};

const en: FeedWords = {
  locale: "en",
  you: "you",
  status: EN_STATUS,
  outcome: { ...EN_STATUS, request: "Request" },
  size: { small: "Small", medium: "Medium", large: "Large" },

  summaryText(summary) {
    return SUMMARY_ORDER.filter((k) => summary[k] > 0)
      .map((k) => `${summary[k]} ${EN_SUMMARY[k][summary[k] > 1 ? 1 : 0]}`)
      .join(", ");
  },

  shortDate: enShortDate,
  longDate: enLongDate,
  dayTitle: enLongDate,
  dayMonth: enDayMonth,
  rangeText(from, to) {
    const a = parts(from);
    const b = parts(to);
    if (from === to) return `${EN_MONTHS_LONG[b.m - 1]} ${b.d}`;
    if (a.m === b.m && a.y === b.y) return `${EN_MONTHS_LONG[b.m - 1]} ${a.d} to ${b.d}`;
    return `${EN_MONTHS_LONG[a.m - 1]} ${a.d} to ${EN_MONTHS_LONG[b.m - 1]} ${b.d}`;
  },
  whenText: enWhen,
  dayMonthNumeric: enDayMonth,
  eventTime(e, timeZone, withDay) {
    if (!recordedLaterDay(e, timeZone)) return enWhen(e.at, timeZone, withDay);
    const day = enDayMonth(e.on);
    return withDay ? `${EN_WEEKDAYS_SHORT[parts(e.on).weekday]} ${day}` : day;
  },
  recordedLateText(e, timeZone) {
    const day = recordedLaterDay(e, timeZone);
    return day ? `recorded on ${enDayMonth(day)}` : null;
  },
  dayHeading(day, today) {
    const ago = daysBetween(day, today);
    if (ago === 0) return "Today";
    if (ago === 1) return "Yesterday";
    return `${EN_WEEKDAYS_LONG[parts(day).weekday]}, ${enDayMonth(day)}`;
  },
  dayDate: (day) => `${EN_WEEKDAYS_LONG[parts(day).weekday]}, ${enDayMonth(day)}`,
  cardDayHeading(day, today) {
    const ago = daysBetween(day, today);
    const long = enLongDate(day);
    const p = parts(day);
    if (ago === 0) return { label: "Today", date: long };
    if (ago === 1) return { label: "Yesterday", date: long };
    return { label: EN_WEEKDAYS_LONG[p.weekday], date: `${EN_MONTHS_LONG[p.m - 1]} ${p.d}` };
  },
  dayTime(iso, timezone, today) {
    const { day, time } = localParts(iso, timezone);
    const ago = daysBetween(day, today);
    return `${ago === 0 ? "today" : ago === 1 ? "yesterday" : enShortDate(day)}, ${time}`;
  },
  askedText(iso, timeZone, today) {
    const { day, time } = localParts(iso, timeZone);
    const ago = daysBetween(day, today);
    if (ago === 0) return `today at ${time}`;
    if (ago === 1) return `yesterday at ${time}`;
    return `on ${enShortDate(day)}`;
  },
  overdueText(daysOverdue) {
    if (daysOverdue <= 0) return "wait due today";
    if (daysOverdue === 1) return "wait overdue since yesterday";
    return `wait overdue by ${daysOverdue} days`;
  },
  overdueShort(daysOverdue) {
    if (daysOverdue <= 0) return "due today";
    if (daysOverdue === 1) return "overdue since yesterday";
    return `overdue by ${daysOverdue} days`;
  },
  staleText: (days) => `idle for ${one(days, "business day", "business days")}`,
  idleText: (days) => one(days, "business day", "business days"),
  recheckRelative(recheckOn, today) {
    const n = daysBetween(today, recheckOn);
    if (n === 0) return { text: "today", overdue: false };
    if (n === 1) return { text: "tomorrow", overdue: false };
    if (n > 1) return { text: `in ${n} days`, overdue: false };
    if (n === -1) return { text: "overdue since yesterday", overdue: true };
    return { text: `overdue by ${-n} days`, overdue: true };
  },

  period: { today: "Today", "7d": "7 days", "30d": "30 days" },
  periodPhrase: { today: "today", "7d": "in the last 7 days", "30d": "in the last 30 days" },
  activityType: {
    update: "Updates",
    status: "Status changes",
    done: "Done",
    created: "New cards",
    discarded: "Discarded",
    other: "Other",
  },
  momentsText: (n) => one(n, "moment", "moments"),
  eventsText: (n) => one(n, "event", "events"),
  familySummary: {
    done: ["done", "done"],
    doing: ["started", "started"],
    wait: ["waiting", "waiting"],
    req: ["request", "requests"],
    neutral: ["update or edit", "updates and edits"],
  },
  tag: {
    done: "Finished",
    recordedDone: "Done",
    discarded: "Discarded",
    waiting: "Waiting",
    waitingClosed: "Wait ended",
    reopened: "Reopened",
    started: "Started",
    edited: "Edited",
    request: "Request",
    update: "Update",
    created: "New card",
  },
  earlierText: (n) => `+${one(n, "earlier update", "earlier updates")}`,
  burstText: (n) => `${n} new cards`,
  forYouText: (n) => `${n} for you`,

  waitSentence: enWaitSentence,
  doneWhenText: (text) => `Done when ${text}`,
  factText(card) {
    const f = card.fact;
    if (!f) return null;
    switch (f.kind) {
      case "waiting":
        return enWaitSentence(f.waiting_for, f.recheck_on);
      case "done_when":
        return `Done when ${sentence(f.text)}`;
      case "discarded":
        return sentence(f.reason);
      case "evidence":
      case "update":
        return sentence(f.text);
    }
  },

  eventPhrase(e, personOf = () => null) {
    switch (e.kind) {
      case "requested":
        return ["asked ", { person: e.to }];
      case "created":
        return ["created the card"];
      case "recorded_done":
        return ["recorded it as done"];
      case "started":
        return [e.done_when ? `started. Done when ${e.done_when.trim().replace(/\.$/, "")}` : "started"];
      case "waiting":
        return ["put it on hold"];
      case "waiting_closed":
        return ["ended the wait"];
      case "moved":
        return [e.to ? `moved it to ${EN_STATUS[e.to]}` : "changed the status"];
      case "reopened":
        return [e.to ? `reopened it in ${EN_STATUS[e.to]}` : "reopened it"];
      case "done":
        return ["finished it"];
      case "discarded":
        return ["discarded it"];
      case "update":
        return ["posted an update"];
      case "field_changed":
        return fieldPhraseWith(e, personOf, {
          name: (f) => EN_FIELDS[f] ?? `the field ${f}`,
          removed: (n) => `removed ${n}`,
          changed: (n) => `changed ${n}`,
          changedTo: (n) => `changed ${n} to `,
          day: enShortDate,
          linkedTo: (ref) => `linked it to objective ${ref}`,
          unlinkedFrom: (ref) => (ref ? `unlinked it from objective ${ref}` : "removed the objective"),
        });
      case "other":
        switch (e.type) {
          case "subtask_done":
            return [e.text ? `finished the subtask ${e.text}` : "finished a subtask"];
          case "subtask_added":
            return [e.text ? `added the subtask ${e.text}` : "added a subtask"];
          case "reverted":
            return ["undid a record"];
          case "triaged":
            return ["triaged it"];
          default:
            return ["recorded a change"];
        }
    }
  },
  phraseText(phrase, viewerHandle) {
    return phrase
      .map((p) => (typeof p === "string" ? p : p.person.handle === viewerHandle ? "you" : p.person.name))
      .join("");
  },
  eventDetail(e) {
    switch (e.kind) {
      case "waiting":
        return enWaitSentence(e.waiting_for, e.recheck_on) || null;
      case "discarded":
        return e.reason ? `Reason: ${sentence(e.reason)}` : null;
      case "update":
        return e.text;
      case "done":
      case "recorded_done":
        return e.evidence && !isUrl(e.evidence) ? sentence(e.evidence) : null;
      default:
        return null;
    }
  },
  chipText: chipTextEn,
  linkName(chip) {
    return `${chip.evidence ? "Evidence: " : ""}${splitBy({ ...chip, ...chipTextEn(chip) }, EN_KINDS[chip.kind])}`;
  },
};

const FEED_WORDS: Record<Locale, FeedWords> = { pt, en };

/** The feed's words in one language. */
export function feedWords(locale: Locale): FeedWords {
  return FEED_WORDS[locale];
}

// ---------------------------------------------------------------- people

/** Two initials for the avatar fallback: "Rodrigo Fontes" "RF", "xvito" "XV". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}
