"use client";

import { Rows2Icon, Rows4Icon } from "lucide-react";
import { type ReactNode, createContext, use, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import {
  DENSITIES,
  DENSITY_COOKIE,
  DENSITY_MAX_AGE,
  type Density,
  FEED_TRANSITION,
} from "./density";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";
import { Segmented } from "./segmented";

type DensityState = { density: Density; setDensity: (d: Density) => void };

const DensityContext = createContext<DensityState>({ density: "comfortable", setDensity: () => {} });

/**
 * Holds the timeline's density for the bar's toggle and the list. The server reads the cookie and
 * passes it in, so the first paint has the right density; a change writes the cookie and re-renders
 * on the client (no server round trip) inside a view transition, so the rows glide to their new
 * layout. React's <ViewTransition> only animates rows whose own DOM changed, and a density change
 * only flips the wrapper's attribute, so this one transition is started by hand: while it runs the
 * wrapper's `data-vt` names every row (caldo.css), with the same classes as a filter change.
 */
export function DensityProvider({ initial, children }: { initial: Density; children: ReactNode }) {
  const [density, setState] = useState<Density>(initial);
  const setDensity = (d: Density) => {
    const secure = window.location.protocol === "https:" ? "; secure" : "";
    document.cookie = `${DENSITY_COOKIE}=${d}; path=/; max-age=${DENSITY_MAX_AGE}; samesite=lax${secure}`;
    const list = document.querySelector<HTMLElement>(".evtl");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!list || reduced || typeof document.startViewTransition !== "function") {
      setState(d);
      return;
    }
    list.dataset.vt = "";
    try {
      const t = document.startViewTransition({ update: () => flushSync(() => setState(d)), types: [FEED_TRANSITION] });
      t.finished.finally(() => delete list.dataset.vt);
    } catch {
      delete list.dataset.vt;
      setState(d);
    }
  };
  return <DensityContext value={{ density, setDensity }}>{children}</DensityContext>;
}

const ICONS: Record<Density, typeof Rows2Icon> = { comfortable: Rows2Icon, compact: Rows4Icon };

/** Density segmented control: two icons, the name in the tooltip and the accessible name. */
export function DensityToggle({ locale }: { locale: Locale }) {
  const { density, setDensity } = use(DensityContext);
  const m = messages(locale).feed;
  return (
    <Segmented label={m.display} className="seg-icons">
      {DENSITIES.map((d) => {
        const Icon = ICONS[d];
        return (
          <button
            key={d}
            type="button"
            aria-pressed={density === d}
            aria-label={m.density[d]}
            data-tip={m.density[d]}
            onClick={() => density !== d && setDensity(d)}
          >
            <Icon className="ic" aria-hidden="true" />
          </button>
        );
      })}
    </Segmented>
  );
}

/** Rows fade up once on the first paint; later changes are view transitions. */
const INTRO_MS = 1200;

/** The timeline wrapper: carries the density and, on first load only, the intro stagger. */
export function DensityScope({ children }: { children: ReactNode }) {
  const { density } = use(DensityContext);
  const [intro, setIntro] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setIntro(false), INTRO_MS);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="evtl" data-density={density} data-intro={intro ? "" : undefined}>
      {children}
    </div>
  );
}
