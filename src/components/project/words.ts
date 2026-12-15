/**
 * Words of the Projeto screen (docs/ui/ds/app-v3.html, A3), in PT-BR and English, and its URL
 * state. `projectWords(locale)` gives one language. Pure: safe on server and client.
 */
import {
  PROJECT_DONE_WEEKS_DEFAULT,
  PROJECT_DONE_WEEKS_MAX,
  PROJECT_TABS,
  type ProjectPageMember,
  type ProjectOpenGroup,
  type ProjectTab,
} from "@/contracts";
import type { ObjectiveOutcome } from "@/domain/objective";
import { addDays } from "@/domain/size";
import { daysBetween, feedWords } from "@/components/feed/words";
import type { Locale } from "@/i18n/locale";

type Params = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** URL state of /p/[slug]: unknown values fall back to the defaults instead of failing the page. */
export function parseProjectParams(params: Params): {
  tab: ProjectTab;
  weeks: number;
  period: "day" | "week";
  workstream: string | undefined;
  objective: string | undefined;
} {
  const tab = PROJECT_TABS.find((t) => t === first(params.tab)) ?? "open";
  const n = Number(first(params.weeks));
  const weeks = Number.isInteger(n) && n >= 1 ? Math.min(n, PROJECT_DONE_WEEKS_MAX) : PROJECT_DONE_WEEKS_DEFAULT;
  const period = first(params.period) === "day" ? "day" : "week";
  const workstream = first(params.workstream)?.trim().toLowerCase().slice(0, 64) || undefined;
  const objective = first(params.objective)?.trim().slice(0, 80) || undefined;
  return { tab, weeks, period, workstream, objective };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const ptFeed = feedWords("pt");
const enFeed = feedWords("en");

/** Monday of the week of `today`, and the one before. */
function weekStarts(today: string): { thisMonday: string; lastMonday: string } {
  const thisMonday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  return { thisMonday, lastMonday: addDays(thisMonday, -7) };
}

const PT_MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const EN_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthIndex = (day: string) => Number(day.slice(5, 7)) - 1;
/** The period runs from the 1st to the last day of one month. */
function isWholeMonth(start: string, end: string): boolean {
  if (!start.endsWith("-01") || start.slice(0, 7) !== end.slice(0, 7)) return false;
  const last = new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)), 0)).getUTCDate();
  return Number(end.slice(8, 10)) === last;
}
type Period = { period_start: string; period_end: string };
/** The one period every objective shares, or null when they differ (or there are none). */
function sharedPeriod(objectives: Period[]): Period | null {
  const [firstOne] = objectives;
  if (!firstOne) return null;
  const same = objectives.every(
    (o) => o.period_start === firstOne.period_start && o.period_end === firstOne.period_end,
  );
  return same ? firstOne : null;
}
/** "O1" out of "SOLAR-O1". */
export const shortObjectiveRef = (ref: string) => ref.slice(ref.lastIndexOf("-") + 1);

const pt = {
  /** "12 abertos, 5 feitos nesta semana". */
  headSub: (open: number, doneThisWeek: number) =>
    `${plural(open, "aberto", "abertos")}, ${plural(doneThisWeek, "feito", "feitos")} nesta semana`,
  /** "líder: skyler", "líderes: skyler, mari"; null without a lead. */
  leadsText(members: ProjectPageMember[]): string | null {
    const leads = members.filter((m) => m.role === "lead").map((m) => m.person.name);
    if (leads.length === 0) return null;
    return `${leads.length === 1 ? "líder" : "líderes"}: ${leads.join(", ")}`;
  },
  role: { lead: "líder", member: "membro", viewer: "leitor" } as Record<ProjectPageMember["role"], string>,
  /** Words of the status counts strip: "3 fazendo", "2 na entrada". */
  stat: { doing: "fazendo", waiting: "aguardando", todo: "a fazer", inbox: "na entrada" } as Record<ProjectOpenGroup, string>,
  /** "1 espera vencida, 1 parado"; null when nothing needs attention. */
  alertSummary(overdue: number, stale: number): string | null {
    const parts = [
      overdue > 0 ? plural(overdue, "espera vencida", "esperas vencidas") : null,
      stale > 0 ? plural(stale, "parado", "parados") : null,
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(", ") : null;
  },
  /** A due date relative to today: "prazo hoje", "prazo amanhã", "prazo 20 nov"; `late` when past. */
  dueText(dueOn: string, today: string): { text: string; late: boolean } {
    const n = daysBetween(today, dueOn);
    if (n === 0) return { text: "prazo hoje", late: false };
    if (n === 1) return { text: "prazo amanhã", late: false };
    if (n < 0) return { text: `prazo era ${ptFeed.dayMonth(dueOn)}`, late: true };
    return { text: `prazo ${ptFeed.dayMonth(dueOn)}`, late: false };
  },
  /** "pediu hoje", "pediu ontem", "pediu em 9 nov" (`askedDay` is the local day of the request). */
  askedShort(askedDay: string, today: string): string {
    const n = daysBetween(askedDay, today);
    if (n <= 0) return "pediu hoje";
    if (n === 1) return "pediu ontem";
    return `pediu em ${ptFeed.dayMonth(askedDay)}`;
  },
  /** Header of a week of done cards: "Esta semana", "Semana passada", else "26 de out a 1 de nov". */
  weekLabel(from: string, to: string, today: string): string {
    const { thisMonday, lastMonday } = weekStarts(today);
    if (from === thisMonday) return "Esta semana";
    if (from === lastMonday) return "Semana passada";
    return ptFeed.rangeText(from, to);
  },
  /**
   * The block above the tabs, named after the active objectives' period: "Objetivos · dezembro"
   * when they all run over the same whole month, "Objetivos · 01/12 → 14/12" when they share
   * another period, else just "Objetivos".
   */
  objectivesTitle(objectives: Period[]): string {
    const shared = sharedPeriod(objectives);
    if (!shared) return "Objetivos";
    if (isWholeMonth(shared.period_start, shared.period_end)) return `Objetivos · ${PT_MONTHS[monthIndex(shared.period_start)]}`;
    return `Objetivos · ${ptFeed.dayMonthNumeric(shared.period_start)} → ${ptFeed.dayMonthNumeric(shared.period_end)}`;
  },
  /** "3 feitos · 1 aberto", "sem cards": reference counts, never progress. */
  objectiveCounts(done: number, open: number): string {
    if (done === 0 && open === 0) return "sem cards";
    return `${plural(done, "feito", "feitos")} · ${plural(open, "aberto", "abertos")}`;
  },
  stalledFor: (days: number) => `parado há ${plural(days, "dia", "dias")}`,
  /** The period of a closed objective: "dezembro de 2026" for a whole month, else "01/12 → 14/12". */
  objectivePeriod(start: string, end: string): string {
    if (isWholeMonth(start, end)) return `${PT_MONTHS[monthIndex(start)]} de ${start.slice(0, 4)}`;
    return `${ptFeed.dayMonthNumeric(start)} → ${ptFeed.dayMonthNumeric(end)}`;
  },
  outcome: { met: "batido", partial: "parcial", missed: "perdido", dropped: "abandonado" } as Record<ObjectiveOutcome, string>,

  ui: {
    archived: ", arquivado",
    sections: "Seções do projeto",
    open: "Abertos",
    done: "Feitos",
    activity: "Atividade",
    people: "Pessoas",
    workstreams: "Frentes",
    all: "Todas",
    nothingOpen: "Nada aberto neste projeto.",
    nothingOpenWorkstream: "Nada aberto nesta frente.",
    lookOn: (day: string) => `olhar em ${day}`,
    doneWhen: "Pronto quando",
    waits: "Espera",
    moreWeeks: (n: number) => `Ver mais ${n} semanas`,
    noneDoneWeek: "Nenhum card feito nesta semana.",
    noneDoneWeeks: (n: number) => `Nenhum card feito nas últimas ${n} semanas.`,
    doneWord: "Feito",
    period: "Período",
    today: "Hoje",
    week: "Semana",
    openInActivity: "Abrir em Atividade",
    noneMoved: (week: boolean) => `Nenhum card deste projeto se moveu ${week ? "nesta semana" : "hoje"}.`,
    nobody: "Ninguém neste projeto ainda.",
    peopleOf: (name: string) => `Pessoas de ${name}`,
    person: "Pessoa",
    roleCol: "Papel",
    you: " (você)",
    rolesNote: "Líder e admin mudam papéis em Administração.",
    loading: "Carregando o projeto",
    objectives: "Objetivos",
    closedObjectives: "Objetivos fechados",
    measure: "medida:",
    withoutObjective: "Sem objetivo:",
    doneRecently: (n: number) => `${plural(n, "feito", "feitos")} em 14 dias`,
    filterObjective: "Filtro de objetivo",
    allObjectives: "Todos",
    clearFilter: "Tirar o filtro",
    noObjective: "Sem objetivo",
    nothingOpenObjective: "Nada aberto com este filtro de objetivo.",
    noneClosed: "Nenhum objetivo fechado ainda.",
    closedBy: "fechado por",
    noCards: "Nenhum card ligado.",
    cardsOf: (ref: string) => `Cards de ${ref}`,
  },
};

export type ProjectWords = typeof pt;

const en: ProjectWords = {
  headSub: (open, doneThisWeek) => `${open} open, ${doneThisWeek} done this week`,
  leadsText(members) {
    const leads = members.filter((m) => m.role === "lead").map((m) => m.person.name);
    if (leads.length === 0) return null;
    return `${leads.length === 1 ? "lead" : "leads"}: ${leads.join(", ")}`;
  },
  role: { lead: "lead", member: "member", viewer: "viewer" },
  stat: { doing: "doing", waiting: "waiting", todo: "to do", inbox: "in the inbox" },
  alertSummary(overdue, stale) {
    const parts = [
      overdue > 0 ? plural(overdue, "overdue wait", "overdue waits") : null,
      stale > 0 ? `${stale} idle` : null,
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(", ") : null;
  },
  dueText(dueOn, today) {
    const n = daysBetween(today, dueOn);
    if (n === 0) return { text: "due today", late: false };
    if (n === 1) return { text: "due tomorrow", late: false };
    if (n < 0) return { text: `was due ${enFeed.dayMonth(dueOn)}`, late: true };
    return { text: `due ${enFeed.dayMonth(dueOn)}`, late: false };
  },
  askedShort(askedDay, today) {
    const n = daysBetween(askedDay, today);
    if (n <= 0) return "asked today";
    if (n === 1) return "asked yesterday";
    return `asked on ${enFeed.dayMonth(askedDay)}`;
  },
  weekLabel(from, to, today) {
    const { thisMonday, lastMonday } = weekStarts(today);
    if (from === thisMonday) return "This week";
    if (from === lastMonday) return "Last week";
    return enFeed.rangeText(from, to);
  },
  objectivesTitle(objectives) {
    const shared = sharedPeriod(objectives);
    if (!shared) return "Objectives";
    if (isWholeMonth(shared.period_start, shared.period_end)) return `Objectives · ${EN_MONTHS[monthIndex(shared.period_start)]}`;
    return `Objectives · ${enFeed.dayMonthNumeric(shared.period_start)} → ${enFeed.dayMonthNumeric(shared.period_end)}`;
  },
  objectiveCounts(done, open) {
    if (done === 0 && open === 0) return "no cards";
    return `${done} done · ${open} open`;
  },
  stalledFor: (days) => `idle for ${plural(days, "day", "days")}`,
  objectivePeriod(start, end) {
    if (isWholeMonth(start, end)) return `${EN_MONTHS[monthIndex(start)]} ${start.slice(0, 4)}`;
    return `${enFeed.dayMonthNumeric(start)} → ${enFeed.dayMonthNumeric(end)}`;
  },
  outcome: { met: "met", partial: "partial", missed: "missed", dropped: "dropped" },

  ui: {
    archived: ", archived",
    sections: "Project sections",
    open: "Open",
    done: "Done",
    activity: "Activity",
    people: "People",
    workstreams: "Workstreams",
    all: "All",
    nothingOpen: "Nothing open in this project.",
    nothingOpenWorkstream: "Nothing open in this workstream.",
    lookOn: (day) => `check on ${day}`,
    doneWhen: "Done when",
    waits: "Waiting on",
    moreWeeks: (n) => `Show ${n} more weeks`,
    noneDoneWeek: "No card done this week.",
    noneDoneWeeks: (n) => `No card done in the last ${n} weeks.`,
    doneWord: "Done",
    period: "Period",
    today: "Today",
    week: "Week",
    openInActivity: "Open in Activity",
    noneMoved: (week) => `No card in this project moved ${week ? "this week" : "today"}.`,
    nobody: "Nobody in this project yet.",
    peopleOf: (name) => `People of ${name}`,
    person: "Person",
    roleCol: "Role",
    you: " (you)",
    rolesNote: "Leads and admins change roles in Administration.",
    loading: "Loading the project",
    objectives: "Objectives",
    closedObjectives: "Closed objectives",
    measure: "measure:",
    withoutObjective: "No objective:",
    doneRecently: (n) => `${n} done in 14 days`,
    filterObjective: "Objective filter",
    allObjectives: "All",
    clearFilter: "Clear the filter",
    noObjective: "No objective",
    nothingOpenObjective: "Nothing open with this objective filter.",
    noneClosed: "No objective closed yet.",
    closedBy: "closed by",
    noCards: "No linked card.",
    cardsOf: (ref) => `Cards of ${ref}`,
  },
};

const PROJECT_WORDS: Record<Locale, ProjectWords> = { pt, en };

/** Projeto words in one language. */
export function projectWords(locale: Locale): ProjectWords {
  return PROJECT_WORDS[locale];
}
