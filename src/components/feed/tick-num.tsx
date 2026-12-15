"use client";

import { useState } from "react";

/**
 * A count that ticks in 6px from the direction it moved when it changes (DESIGN.md motion rule 5):
 * up from below when it grew, down from above when it shrank. Still on the first paint.
 */
export function TickNum({ value }: { value: number }) {
  const [last, setLast] = useState(value);
  const [dir, setDir] = useState<"up" | "down" | null>(null);
  if (value !== last) {
    setDir(value > last ? "up" : "down");
    setLast(value);
  }
  return (
    <b key={value} className="tick" data-dir={dir ?? undefined}>
      {value}
    </b>
  );
}
