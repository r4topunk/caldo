"use client";

import { SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState, useTransition } from "react";
import { type ActivityState, activityUrl, Q_MAX } from "./activity-url";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";
import { FEED_TRANSITION } from "./density";

const DEBOUNCE_MS = 350;

/** True when a key press is meant for a text field. */
function typingIn(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

/**
 * The timeline search. A GET form, so Enter works without JS; with JS it updates `q=` in the URL
 * after a pause in typing (no history entry per keystroke), and `/` anywhere on the page focuses it.
 */
export function ActivitySearch({ state, locale }: { state: ActivityState; locale: Locale }) {
  const m = messages(locale).feed;
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(state.q);
  const [sent, setSent] = useState(state.q);
  const [seenQ, setSeenQ] = useState(state.q);
  const [pending, startTransition] = useTransition();

  // A new q from outside (Limpar tudo, a chip, back/forward) replaces the text; the echo of what
  // was just typed does not, so a slow response never eats newer keystrokes.
  if (state.q !== seenQ) {
    setSeenQ(state.q);
    if (state.q !== sent) {
      setValue(state.q);
      setSent(state.q);
    }
  }

  const go = (q: string) => {
    const next = q.trim().slice(0, Q_MAX);
    setSent(next);
    if (next === state.q) return;
    startTransition(() =>
      router.replace(activityUrl({ ...state, q: next }), { scroll: false, transitionTypes: [FEED_TRANSITION] }),
    );
  };
  const goRef = useRef(go);
  useEffect(() => {
    goRef.current = go;
  });

  useEffect(() => {
    if (value.trim() === sent) return;
    const t = setTimeout(() => goRef.current(value), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [value, sent]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || typingIn(e.target)) return;
      e.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    go(value);
  };

  // Without JS the form carries the rest of the state as hidden fields.
  const hidden: [string, string][] = [];
  if (state.period !== "7d") hidden.push(["period", state.period]);
  for (const v of state.projects) hidden.push(["project", v]);
  for (const v of state.ws) hidden.push(["ws", v]);
  for (const v of state.people) hidden.push(["person", v]);
  for (const v of state.types) hidden.push(["type", v]);
  for (const v of state.statuses) hidden.push(["status", v]);

  return (
    <form className="inp asearch" role="search" action="/feed" method="get" onSubmit={onSubmit} aria-busy={pending}>
      <SearchIcon className="g" aria-hidden="true" />
      {hidden.map(([k, v]) => (
        <input key={`${k}=${v}`} type="hidden" name={k} value={v} />
      ))}
      <input
        ref={input}
        type="search"
        name="q"
        value={value}
        maxLength={Q_MAX}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.preventDefault();
            setValue("");
          }
        }}
        placeholder={m.searchPlaceholder}
        aria-label={m.searchLabel}
        aria-keyshortcuts="/"
        autoComplete="off"
        spellCheck={false}
      />
      <kbd aria-hidden="true">/</kbd>
    </form>
  );
}
