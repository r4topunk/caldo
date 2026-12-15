/**
 * Words of the /cards screen, in PT-BR and English. `cardsWords(locale)` gives one language. Pure:
 * safe on server and client.
 */
import type { CardQueryDue, CardQuerySort, CardQueryStatus } from "@/contracts";
import type { Locale } from "@/i18n/locale";

const pt = {
  /** Option labels of the status filter ("Status abertos"). */
  status: {
    open: "abertos",
    all: "todos",
    inbox: "Entrada",
    todo: "A fazer",
    doing: "Fazendo",
    waiting: "Aguardando",
    done: "Feitos",
    discarded: "Descartados",
  } as Record<CardQueryStatus, string>,
  due: {
    overdue: "vencido",
    next7: "próximos 7 dias",
    next30: "próximos 30 dias",
    set: "com prazo",
    none: "sem prazo",
  } as Record<CardQueryDue, string>,
  sort: { recent: "último registro", due: "prazo", created: "mais novos" } as Record<CardQuerySort, string>,
  scope: {
    open: ["aberto", "abertos"],
    all: ["card", "cards"],
    inbox: ["na entrada", "na entrada"],
    todo: ["a fazer", "a fazer"],
    doing: ["fazendo", "fazendo"],
    waiting: ["aguardando", "aguardando"],
    done: ["feito", "feitos"],
    discarded: ["descartado", "descartados"],
  } as Record<CardQueryStatus, [string, string]>,
  /** "5 de 41 abertos" when narrowed, "41 abertos" otherwise. */
  of: (total: number, scopeTotal: number, word: string) => `${total} de ${scopeTotal} ${word}`,

  ui: {
    title: "Cards",
    card: "Card",
    project: "Projeto",
    owner: "Dono",
    status: "Status",
    lastRecord: "Último registro",
    due: "Prazo",
    noneFiltered: "Nenhum card com esses filtros.",
    none: "Nenhum card aqui.",
    clearFilters: "Limpar filtros",
    noOwner: "sem dono",
    you: "você",
    pages: "Páginas",
    previous: "Anterior",
    next: "Próxima",
    page: (page: number, pages: number) => `Página ${page} de ${pages}`,
    note: "A consulta inteira fica na URL: o link copiado mostra a mesma lista para quem abrir.",
    loading: "Carregando os cards",
    searchPlaceholder: "Título, definição ou ref",
    search: "Buscar cards",
    all: "todos",
    allWorkstreams: "todas",
    workstream: "Frente",
    any: "qualquer",
    requester: "Pedido por",
    attention: "Só parados ou vencidos",
    order: "Ordem",
    apply: "Aplicar",
    copied: "Link copiado",
    copy: "Copiar link da consulta",
  },
};

export type CardsWords = typeof pt;

const en: CardsWords = {
  status: {
    open: "open",
    all: "all",
    inbox: "Inbox",
    todo: "To do",
    doing: "Doing",
    waiting: "Waiting",
    done: "Done",
    discarded: "Discarded",
  },
  due: {
    overdue: "overdue",
    next7: "next 7 days",
    next30: "next 30 days",
    set: "with a due date",
    none: "no due date",
  },
  sort: { recent: "latest record", due: "due date", created: "newest" },
  scope: {
    open: ["open", "open"],
    all: ["card", "cards"],
    inbox: ["in the inbox", "in the inbox"],
    todo: ["to do", "to do"],
    doing: ["doing", "doing"],
    waiting: ["waiting", "waiting"],
    done: ["done", "done"],
    discarded: ["discarded", "discarded"],
  },
  of: (total, scopeTotal, word) => `${total} of ${scopeTotal} ${word}`,

  ui: {
    title: "Cards",
    card: "Card",
    project: "Project",
    owner: "Owner",
    status: "Status",
    lastRecord: "Latest record",
    due: "Due",
    noneFiltered: "No card matches these filters.",
    none: "No cards here.",
    clearFilters: "Clear filters",
    noOwner: "no owner",
    you: "you",
    pages: "Pages",
    previous: "Previous",
    next: "Next",
    page: (page, pages) => `Page ${page} of ${pages}`,
    note: "The whole query lives in the URL: the copied link shows the same list to whoever opens it.",
    loading: "Loading the cards",
    searchPlaceholder: "Title, definition or ref",
    search: "Search cards",
    all: "all",
    allWorkstreams: "all",
    workstream: "Workstream",
    any: "any",
    requester: "Requested by",
    attention: "Only idle or overdue",
    order: "Sort",
    apply: "Apply",
    copied: "Link copied",
    copy: "Copy query link",
  },
};

const CARDS_WORDS: Record<Locale, CardsWords> = { pt, en };

/** /cards words in one language. */
export function cardsWords(locale: Locale): CardsWords {
  return CARDS_WORDS[locale];
}

/** "5 de 41 abertos" when narrowed, "41 abertos" otherwise. */
export function countText(
  w: CardsWords,
  total: number,
  scopeTotal: number,
  status: CardQueryStatus,
  filtered: boolean,
): string {
  const word = w.scope[status][scopeTotal === 1 ? 0 : 1];
  return filtered ? w.of(total, scopeTotal, word) : `${scopeTotal} ${word}`;
}
