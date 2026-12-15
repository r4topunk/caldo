/**
 * Words of Meu dia and Time (docs/ui/ds/app-v3.html), in PT-BR and English. `meWords(locale)`
 * gives one language. Pure: safe on server and client.
 */
import type { FeedCardEvent } from "@/contracts";
import { feedWords, localParts, sentence } from "@/components/feed/words";
import type { Locale } from "@/i18n/locale";

const isUrl = (v: string | null) => !!v && /^https?:\/\//i.test(v.trim());
const one = (n: number, singular: string, plural: string) => `${n} ${n === 1 ? singular : plural}`;

const ptFeed = feedWords("pt");
const enFeed = feedWords("en");

const pt = {
  /** The check-in line of the head: "Check-in às 09:12, sem check-out". */
  checkText(check: { checked_in_at: string | null; checked_out_at: string | null }, timeZone: string): string {
    const time = (iso: string) => localParts(iso, timeZone).time;
    if (!check.checked_in_at) {
      return check.checked_out_at ? `Sem check-in, check-out às ${time(check.checked_out_at)}` : "Sem check-in hoje";
    }
    const out = check.checked_out_at ? `check-out às ${time(check.checked_out_at)}` : "sem check-out";
    return `Check-in às ${time(check.checked_in_at)}, ${out}`;
  },
  /**
   * A line of "Registrado hoje": what happened to the card ("registro", "entrou em Fazendo",
   * "feito, pequena") and the text under it, if any.
   */
  recordedLine(e: FeedCardEvent, viewerHandle: string): { what: string; pay: string | null } {
    const S = ptFeed.status;
    switch (e.kind) {
      case "update":
        return { what: "registro", pay: e.text };
      case "started":
        return { what: `entrou em ${S.doing}`, pay: null };
      case "moved":
        return { what: e.to ? `entrou em ${S[e.to]}` : "mudou de status", pay: null };
      case "waiting":
        return { what: `entrou em ${S.waiting}`, pay: e.waiting_for ? sentence(e.waiting_for) : null };
      case "waiting_closed":
        return { what: `saiu de ${S.waiting}`, pay: null };
      case "done":
      case "recorded_done":
        return {
          what: e.size ? `feito, ${ptFeed.size[e.size].toLowerCase()}` : "feito",
          pay: e.evidence && !isUrl(e.evidence) ? sentence(e.evidence) : null,
        };
      case "created":
        return { what: `criado em ${S[e.status]}`, pay: null };
      case "requested":
        return { what: `pedido para ${e.to.handle === viewerHandle ? "você" : e.to.name}`, pay: null };
      case "reopened":
        return { what: e.to ? `reaberto em ${S[e.to]}` : "reaberto", pay: null };
      case "discarded":
        return { what: "descartado", pay: e.reason ? sentence(e.reason) : null };
      default:
        return { what: ptFeed.phraseText(ptFeed.eventPhrase(e), viewerHandle), pay: null };
    }
  },
  /** What someone else did on a followed card, without the actor: "registrou", "concluiu"… */
  followedVerb(e: FeedCardEvent, viewerHandle: string): string {
    return e.kind === "update" ? "registrou" : ptFeed.phraseText(ptFeed.eventPhrase(e), viewerHandle);
  },
  /** "1 pessoa", "5 pessoas". */
  peopleCount: (n: number) => one(n, "pessoa", "pessoas"),
  /** "hoje", "ontem", "em 9 nov": when a request was made, relative to today. */
  askedDay: (ago: number, day: string) => (ago <= 0 ? "hoje" : ago === 1 ? "ontem" : `em ${ptFeed.dayMonth(day)}`),

  ui: {
    myDay: "Meu dia",
    phrases: ["/checkin", "/checkout", "o que está comigo no Caldo?"],
    todo: "A fazer",
    nothingOpenMine: "Nada aberto com você.",
    nothingOpen: (name: string) => `Nada aberto com ${name}.`,
    sideLabel: "Hoje e acompanhando",
    attention: "Pede atenção",
    askedFor: "pediu para",
    mentioned: "mencionou",
    owner: "dono ",
    with: "com ",
    doneWhen: "Pronto quando",
    waits: "Espera",
    lookOn: (day: string) => `olhar em ${day}`,
    asked: "pediu",
    due: (day: string) => `prazo ${day}`,
    recordedToday: "Registrado hoje",
    toCheckout: "vai para o check-out",
    nothingRecorded: "Nada registrado hoje.",
    following: "Acompanhando",
    quietSince: (day: string) => `sem novidade desde ${day}`,
    loading: "Carregando",
    loadingShort: "carregando…",
    loadingTeam: "Carregando o time",
    team: "Time",
    teamSub: (people: string) => `${people}, o que cada uma tem em andamento`,
    teamPerson: "Pessoa",
    teamDoing: "Fazendo agora",
    teamWaiting: "Aguardando",
    teamProjects: "Projetos",
    teamTable: "Pessoas do time",
    nothingDoing: "nada em andamento",
    teamNote:
      "Cada pessoa abre na sua própria página, igual ao Meu dia. Sem contagem de feitos nem ranking: números por pessoa ficam na ata semanal.",
    connectTitle: "Seu agente ainda não está conectado.",
    connectBody: "É por ele que você faz check-in e registra o dia no Caldo.",
    connectLink: "Conectar agente →",
  },
};

export type MeWords = typeof pt;

const en: MeWords = {
  checkText(check, timeZone) {
    const time = (iso: string) => localParts(iso, timeZone).time;
    if (!check.checked_in_at) {
      return check.checked_out_at ? `No check-in, checked out at ${time(check.checked_out_at)}` : "No check-in today";
    }
    const out = check.checked_out_at ? `checked out at ${time(check.checked_out_at)}` : "no check-out";
    return `Checked in at ${time(check.checked_in_at)}, ${out}`;
  },
  recordedLine(e, viewerHandle) {
    const S = enFeed.status;
    switch (e.kind) {
      case "update":
        return { what: "update", pay: e.text };
      case "started":
        return { what: `moved to ${S.doing}`, pay: null };
      case "moved":
        return { what: e.to ? `moved to ${S[e.to]}` : "changed status", pay: null };
      case "waiting":
        return { what: `moved to ${S.waiting}`, pay: e.waiting_for ? sentence(e.waiting_for) : null };
      case "waiting_closed":
        return { what: `left ${S.waiting}`, pay: null };
      case "done":
      case "recorded_done":
        return {
          what: e.size ? `done, ${enFeed.size[e.size].toLowerCase()}` : "done",
          pay: e.evidence && !isUrl(e.evidence) ? sentence(e.evidence) : null,
        };
      case "created":
        return { what: `created in ${S[e.status]}`, pay: null };
      case "requested":
        return { what: `requested from ${e.to.handle === viewerHandle ? "you" : e.to.name}`, pay: null };
      case "reopened":
        return { what: e.to ? `reopened in ${S[e.to]}` : "reopened", pay: null };
      case "discarded":
        return { what: "discarded", pay: e.reason ? sentence(e.reason) : null };
      default:
        return { what: enFeed.phraseText(enFeed.eventPhrase(e), viewerHandle), pay: null };
    }
  },
  followedVerb(e, viewerHandle) {
    return e.kind === "update" ? "posted an update" : enFeed.phraseText(enFeed.eventPhrase(e), viewerHandle);
  },
  peopleCount: (n) => one(n, "person", "people"),
  askedDay: (ago, day) => (ago <= 0 ? "today" : ago === 1 ? "yesterday" : `on ${enFeed.dayMonth(day)}`),

  ui: {
    myDay: "My day",
    phrases: ["/checkin", "/checkout", "what's on me in Caldo?"],
    todo: "To do",
    nothingOpenMine: "Nothing open with you.",
    nothingOpen: (name) => `Nothing open with ${name}.`,
    sideLabel: "Today and following",
    attention: "Needs attention",
    askedFor: "asked",
    mentioned: "mentioned",
    owner: "owner ",
    with: "with ",
    doneWhen: "Done when",
    waits: "Waiting on",
    lookOn: (day) => `check on ${day}`,
    asked: "asked",
    due: (day) => `due ${day}`,
    recordedToday: "Recorded today",
    toCheckout: "goes into the check-out",
    nothingRecorded: "Nothing recorded today.",
    following: "Following",
    quietSince: (day) => `nothing new since ${day}`,
    loading: "Loading",
    loadingShort: "loading…",
    loadingTeam: "Loading the team",
    team: "Team",
    teamSub: (people) => `${people}, what each one has in progress`,
    teamPerson: "Person",
    teamDoing: "Doing now",
    teamWaiting: "Waiting",
    teamProjects: "Projects",
    teamTable: "Team members",
    nothingDoing: "nothing in progress",
    teamNote:
      "Each person opens on their own page, just like My day. No done counts and no ranking: numbers per person go in the weekly minutes.",
    connectTitle: "Your agent is not connected yet.",
    connectBody: "It is how you check in and record your day in Caldo.",
    connectLink: "Connect an agent →",
  },
};

const ME_WORDS: Record<Locale, MeWords> = { pt, en };

/** Meu dia and Time words in one language. */
export function meWords(locale: Locale): MeWords {
  return ME_WORDS[locale];
}
