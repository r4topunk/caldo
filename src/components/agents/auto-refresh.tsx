"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Re-renders the current route every few seconds while the tab is visible (the /connect wait state). */
export function AutoRefresh({ everyMs = 4000 }: { everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, everyMs);
    return () => clearInterval(id);
  }, [router, everyMs]);
  return null;
}
