"use client";

import { ChevronDownIcon, SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import type { FormEvent, ReactNode } from "react";
import {
  CARD_QUERY_DUE,
  CARD_QUERY_SORTS,
  CARD_QUERY_STATUSES,
  type Person,
  type ProjectRef,
  type WorkstreamRef,
} from "@/contracts";
import { cn } from "@/lib/utils";
import { type CardsState, cardsUrl, parseCardsParams } from "./cards-url";
import type { Locale } from "@/i18n/locale";
import { cardsWords } from "./words";

/** `.fb` with a native select inside: the label, then the value in bold. */
function Pick({
  label,
  name,
  value,
  on,
  children,
}: {
  label: string;
  name: string;
  value: string;
  on: boolean;
  children: ReactNode;
}) {
  return (
    <label className={cn("fb", on && "on")}>
      {label}
      <span className="fsel">
        <select name={name} defaultValue={value}>
          {children}
        </select>
        <ChevronDownIcon className="g" aria-hidden="true" />
      </span>
    </label>
  );
}

/**
 * The filter row of /cards: a GET form, so it works without JS. With JS, a change navigates at
 * once to the canonical URL (defaults left out, page reset). Remount it per URL (`key`) so the
 * fields follow links such as "Limpar filtros".
 */
export function CardsFilterForm({
  state,
  projects,
  workstreams,
  people,
  viewer,
  locale,
}: {
  locale: Locale;
  state: CardsState;
  projects: ProjectRef[];
  /** Of the filtered project; empty without one. */
  workstreams: WorkstreamRef[];
  people: Person[];
  viewer: string;
}) {
  const router = useRouter();
  const w = cardsWords(locale);
  const ui = w.ui;

  function go(form: HTMLFormElement) {
    const data = new FormData(form);
    const params: Record<string, string> = {};
    for (const [k, v] of data.entries()) if (typeof v === "string") params[k] = v;
    // A workstream belongs to one project: switching projects drops it.
    if ((params.project || null) !== state.project) delete params.workstream;
    router.push(cardsUrl({ ...parseCardsParams(params), page: 1 }), { scroll: false });
  }

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    go(e.currentTarget);
  };
  const onChange = (e: FormEvent<HTMLFormElement>) => {
    // The text field waits for Enter; selects and the checkbox apply at once.
    if ((e.target as HTMLElement).tagName === "INPUT" && (e.target as HTMLInputElement).type === "search") {
      return;
    }
    go(e.currentTarget);
  };

  const ordered = [...people.filter((p) => p.handle === viewer), ...people.filter((p) => p.handle !== viewer)];
  const personOptions = ordered.map((p) => (
    <option key={p.handle} value={p.handle.toLowerCase()}>
      {p.handle === viewer ? ui.you : p.name}
    </option>
  ));

  return (
    <form className="filt" action="/cards" method="get" role="search" onSubmit={onSubmit} onChange={onChange}>
      <label className="inp">
        <SearchIcon className="g" aria-hidden="true" />
        <input
          type="search"
          name="q"
          defaultValue={state.q}
          placeholder={ui.searchPlaceholder}
          aria-label={ui.search}
          maxLength={200}
        />
      </label>
      <Pick label={ui.status} name="status" value={state.status} on={state.status !== "open"}>
        {CARD_QUERY_STATUSES.map((s) => (
          <option key={s} value={s}>
            {w.status[s]}
          </option>
        ))}
      </Pick>
      <Pick label={ui.project} name="project" value={state.project ?? ""} on={!!state.project}>
        <option value="">{ui.all}</option>
        {projects.map((p) => (
          <option key={p.id} value={p.slug.toLowerCase()}>
            {p.name}
          </option>
        ))}
      </Pick>
      {state.project && workstreams.length > 0 ? (
        <Pick label={ui.workstream} name="workstream" value={state.workstream ?? ""} on={!!state.workstream}>
          <option value="">{ui.allWorkstreams}</option>
          {workstreams.map((w) => (
            <option key={w.slug} value={w.slug}>
              {w.name}
            </option>
          ))}
        </Pick>
      ) : null}
      <Pick label={ui.owner} name="owner" value={state.owner ?? ""} on={!!state.owner}>
        <option value="">{ui.any}</option>
        {personOptions}
      </Pick>
      <Pick label={ui.requester} name="requester" value={state.requester ?? ""} on={!!state.requester}>
        <option value="">{ui.any}</option>
        {personOptions}
      </Pick>
      <Pick label={ui.due} name="due" value={state.due ?? ""} on={!!state.due}>
        <option value="">{ui.any}</option>
        {CARD_QUERY_DUE.map((d) => (
          <option key={d} value={d}>
            {w.due[d]}
          </option>
        ))}
      </Pick>
      <label className={cn("fb", state.attention && "on")}>
        <input type="checkbox" name="attention" value="1" defaultChecked={state.attention} className="vh" />
        {ui.attention}
      </label>
      <Pick label={ui.order} name="sort" value={state.sort} on={false}>
        {CARD_QUERY_SORTS.map((s) => (
          <option key={s} value={s}>
            {w.sort[s]}
          </option>
        ))}
      </Pick>
      <noscript>
        <button type="submit" className="btn sec">
          {ui.apply}
        </button>
      </noscript>
    </form>
  );
}
