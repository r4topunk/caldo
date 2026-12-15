"use client";

import { useEffect } from "react";

/** Seconds the page must be visible before what it shows counts as seen. */
const SEEN_AFTER_MS = 2000;

/**
 * Marks the newest event of the unfiltered timeline as seen once the page has been visible for a
 * moment, so the next visit (a reload, another tab, another device) draws "visto até aqui" there.
 * The line on this page stays where it was drawn. Renders nothing.
 */
export function SeenMarker({ at, mark }: { at: string; mark: (at: string) => Promise<void> }) {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let done = false;
    const arm = () => {
      if (done || document.visibilityState !== "visible" || timer) return;
      timer = setTimeout(() => {
        done = true;
        mark(at).catch(() => {});
      }, SEEN_AFTER_MS);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") arm();
      else if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };
    arm();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (timer) clearTimeout(timer);
    };
  }, [at, mark]);
  return null;
}
