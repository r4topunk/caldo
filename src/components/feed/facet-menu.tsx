"use client";

import { CheckIcon, ChevronDownIcon, SearchIcon } from "lucide-react";
import { type MouseEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { Person, ProjectRef } from "@/contracts";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";
import { cn } from "@/lib/utils";
import { Avatar, ProjectMark } from "./marks";
import { ToggleLink } from "./toggle-link";

export type FacetMark =
  | { kind: "project"; project: Pick<ProjectRef, "name" | "icon_url"> }
  | { kind: "person"; person: Person };

export type FacetOption = {
  value: string;
  label: string;
  count: number;
  selected: boolean;
  /** The URL with this option toggled. */
  href: string;
  /** Group heading (Frente with several projects). */
  group?: string;
  mark?: FacetMark;
};

/** Marks a trigger stacks when several options are selected. */
const STACK_MAX = 3;

function Mark({ mark, viewer, locale }: { mark: FacetMark; viewer?: string; locale: Locale }) {
  if (mark.kind === "project") return <ProjectMark project={mark.project} size="sm" />;
  return <Avatar person={mark.person} viewer={viewer} locale={locale} decorative />;
}

/** Was `selected` turned on by the last navigation? Drives the check's pop, once. */
function useJustOn(selected: boolean): boolean {
  const [was, setWas] = useState(selected);
  const [just, setJust] = useState(false);
  if (selected !== was) {
    setWas(selected);
    setJust(selected);
  }
  return just;
}

function Option({ option, viewer, locale }: { option: FacetOption; viewer?: string; locale: Locale }) {
  const just = useJustOn(option.selected);
  return (
    <li>
      <ToggleLink
        href={option.href}
        pressed={option.selected}
        className={cn("fopt", option.count === 0 && !option.selected && "zero")}
        aria-label={`${option.label}, ${option.count}`}
      >
        <span className={cn("ck", just && "just")} aria-hidden="true">
          <CheckIcon className="ic" />
        </span>
        {option.mark ? <Mark mark={option.mark} viewer={viewer} locale={locale} /> : null}
        <span className="nm">{option.label}</span>
        <span className="n">{option.count}</span>
      </ToggleLink>
    </li>
  );
}

/** Values in the order they had when the list opened: the selected ones first, then the rest. */
type Frozen = { selected: string[]; rest: string[] };

function orderOf(options: FacetOption[]): Frozen {
  return {
    selected: options.filter((o) => o.selected).map((o) => o.value),
    rest: options.filter((o) => !o.selected).map((o) => o.value),
  };
}

/**
 * A multiselect filter of the timeline bar (DESIGN.md "Multiselect filter"): a native disclosure
 * (opens without JS) holding a text filter and the options. Each option is a link to the URL with it
 * toggled, so the server recounts every facet; the panel stays open across those navigations, and
 * while it is open the order it opened with stays put ("Selecionados" on top), so a checked option
 * never jumps under the pointer. Options with 0 under the other filters are dimmed, still clickable.
 */
export function FacetMenu({
  label,
  icon,
  options,
  clearHref,
  viewer,
  filterPlaceholder,
  locale,
}: {
  locale: Locale;
  label: string;
  /** The facet's icon (an element: this is a client component). */
  icon: ReactNode;
  options: FacetOption[];
  /** The URL without this facet ("Limpar" in the footer). */
  clearHref: string;
  viewer?: string;
  filterPlaceholder: string;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [frozen, setFrozen] = useState<Frozen | null>(null);
  const panelId = useId();
  const m = messages(locale).feed;
  const selected = options.filter((o) => o.selected);

  // Close with the leave animation (DESIGN.md motion rule 2); instantly under reduced motion.
  const closeRef = useRef<() => void>(() => {});
  useEffect(() => {
    closeRef.current = () => {
      const el = ref.current;
      if (!el?.open || el.dataset.leaving !== undefined) return;
      const panel = el.querySelector<HTMLElement>(".fmenu-p");
      if (!panel || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        el.open = false;
        return;
      }
      el.dataset.leaving = "";
      const done = () => {
        delete el.dataset.leaving;
        el.open = false;
      };
      panel.addEventListener("animationend", done, { once: true });
      // A backstop in case the animation never runs (hidden tab).
      setTimeout(() => el.dataset.leaving !== undefined && done(), 300);
    };
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onDown = (e: PointerEvent) => {
      if (el.open && !el.contains(e.target as Node)) closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && el.open) {
        closeRef.current();
        el.querySelector<HTMLElement>("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    el.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      el.removeEventListener("keydown", onKey);
    };
  }, []);

  const onSummaryClick = (e: MouseEvent<HTMLElement>) => {
    if (ref.current?.open) {
      e.preventDefault();
      closeRef.current();
    }
  };

  const needle = text.trim().toLocaleLowerCase("pt-BR");
  const matches = (o: FacetOption) => !needle || `${o.label} ${o.group ?? ""}`.toLocaleLowerCase("pt-BR").includes(needle);
  const byValue = new Map(options.map((o) => [o.value, o]));
  const order = frozen ?? orderOf(options);
  const known = new Set([...order.selected, ...order.rest]);
  const pick = (values: string[]) => values.map((v) => byValue.get(v)).filter((o): o is FacetOption => !!o && matches(o));
  const top = pick(order.selected);
  // Options that appeared while the list was open go at the end.
  const rest = [...pick(order.rest), ...options.filter((o) => !known.has(o.value) && matches(o))];
  const groups = rest.some((o) => o.group) ? [...new Set(rest.map((o) => o.group ?? ""))] : null;

  const list = (items: FacetOption[]) => (
    <ul>
      {items.map((o) => (
        <Option key={o.value} option={o} viewer={viewer} locale={locale} />
      ))}
    </ul>
  );

  return (
    <details
      ref={ref}
      className="fmenu"
      onToggle={(e) => {
        const open = e.currentTarget.open;
        setFrozen(open ? orderOf(options) : null);
        if (!open) setText("");
        // Focus the text filter, except on touch screens where it would pop the keyboard.
        if (open && window.matchMedia("(pointer: fine)").matches) filterRef.current?.focus();
      }}
    >
      <summary className={cn("trg", selected.length > 0 && "set")} aria-controls={panelId} onClick={onSummaryClick}>
        <Trigger label={label} icon={icon} selected={selected} viewer={viewer} locale={locale} />
        <ChevronDownIcon className="ic chev" aria-hidden="true" />
      </summary>
      <div className="fmenu-p" id={panelId}>
        <label className="q">
          <SearchIcon className="ic" aria-hidden="true" />
          <input
            ref={filterRef}
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={filterPlaceholder}
            aria-label={m.findIn(label.toLowerCase())}
            autoComplete="off"
          />
        </label>
        <div className="fmenu-l">
          {top.length === 0 && rest.length === 0 ? <p className="lab">{m.nothingFound}</p> : null}
          {top.length > 0 ? (
            <div role="group" aria-label={m.selected}>
              <p className="lab">{m.selected}</p>
              {list(top)}
              {rest.length > 0 ? <div className="sep" /> : null}
            </div>
          ) : null}
          {groups
            ? groups.map((g) => (
                <div key={g} role="group" aria-label={g || label}>
                  {g ? <p className="lab">{g}</p> : null}
                  {list(rest.filter((o) => (o.group ?? "") === g))}
                </div>
              ))
            : rest.length > 0
              ? list(rest)
              : null}
        </div>
        {selected.length > 0 ? (
          <>
            <div className="sep" />
            <ToggleLink href={clearHref} className="fopt clr">
              {m.clearFacet(label.toLowerCase())}
            </ToggleLink>
          </>
        ) : null}
      </div>
    </details>
  );
}

/**
 * The trigger's face: icon and label; with one selection that option's mark and name; with
 * several, up to three stacked marks, the label and the count. A mark that just joined pops in.
 */
function Trigger({
  label,
  icon,
  selected,
  viewer,
  locale,
}: {
  label: string;
  icon: ReactNode;
  selected: FacetOption[];
  viewer?: string;
  locale: Locale;
}) {
  const values = selected.map((o) => o.value);
  const key = values.join(" ");
  const [seen, setSeen] = useState(key);
  const [joined, setJoined] = useState<string[]>([]);
  if (key !== seen) {
    const before = new Set(seen.split(" "));
    setSeen(key);
    setJoined(values.filter((v) => !before.has(v)));
  }
  if (selected.length === 0) {
    return (
      <>
        {icon}
        {label}
      </>
    );
  }
  const marked = selected
    .flatMap((o) => (o.mark ? [{ value: o.value, mark: o.mark }] : []))
    .slice(0, STACK_MAX);
  return (
    <>
      {marked.length > 0 ? (
        <span className="stk" aria-hidden="true">
          {marked.map((o) => (
            <span key={o.value} className={cn("si", joined.includes(o.value) && "just")}>
              <Mark mark={o.mark} viewer={viewer} locale={locale} />
            </span>
          ))}
        </span>
      ) : (
        icon
      )}
      {selected.length === 1 ? (
        <span className="one">
          <span className="vh">{label}: </span>
          {selected[0].label}
        </span>
      ) : (
        <>
          {label}{" "}
          <span className="c" aria-label={messages(locale).feed.nSelected(selected.length)}>
            {selected.length}
          </span>
        </>
      )}
    </>
  );
}
