import Link from "next/link";
import type { ReactNode } from "react";

export type Tab = { key: string; label: ReactNode; count?: number };

type Query = Record<string, string | string[] | undefined>;

/** The tab named by a search param value, or the first tab when the value is missing or unknown. */
export function pickTab<K extends string>(value: string | string[] | undefined, keys: readonly K[]): K {
  const v = Array.isArray(value) ? value[0] : value;
  return keys.find((k) => k === v) ?? keys[0];
}

/**
 * Link to `pathname` with `param=key`, other params kept. The first tab is the default and drops the
 * param; other params of the old tab are kept as they are.
 */
export function tabHref(pathname: string, query: Query, param: string, key: string, defaultKey: string): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (k === param || v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) qs.append(k, one);
  }
  if (key !== defaultKey) qs.set(param, key);
  const s = qs.toString();
  return s ? `${pathname}?${s}` : pathname;
}

/**
 * Tabs driven by a URL search param (app-v3.html `.tabs`): server-rendered links, no client state.
 * The current tab carries `aria-current="page"`. Resolve `current` with `pickTab`.
 */
export function Tabs({
  label,
  tabs,
  current,
  pathname,
  query = {},
  param = "tab",
}: {
  /** Accessible name of the tab bar, e.g. "Seções do projeto". */
  label: string;
  tabs: Tab[];
  current: string;
  pathname: string;
  /** The page's current search params, kept on every tab link. */
  query?: Query;
  param?: string;
}) {
  const first = tabs[0]?.key ?? "";
  return (
    <nav className="tabs" aria-label={label}>
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={tabHref(pathname, query, param, t.key, first)}
          aria-current={t.key === current ? "page" : undefined}
          scroll={false}
        >
          {t.label}
          {t.count !== undefined ? <b>{t.count}</b> : null}
        </Link>
      ))}
    </nav>
  );
}
