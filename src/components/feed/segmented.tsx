"use client";

import { type MouseEvent, type ReactNode, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/** Moves the thumb under `target` (one of the group's options). */
function place(thumb: HTMLElement, target: HTMLElement | null) {
  if (!target) {
    thumb.style.opacity = "0";
    return;
  }
  thumb.style.opacity = "";
  thumb.style.left = `${target.offsetLeft}px`;
  thumb.style.width = `${target.offsetWidth}px`;
}

/**
 * A segmented control (period, density): its options are links or buttons carrying aria-pressed;
 * one thumb slides under the pressed one (DESIGN.md motion rule 4). The thumb moves on click, before
 * the navigation lands, and settles on whatever the server says is pressed. Without JS the pressed
 * option keeps its own fill.
 */
export function Segmented({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const group = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const g = group.current;
    const t = thumb.current;
    if (!g || !t) return;
    place(t, g.querySelector<HTMLElement>('[aria-pressed="true"]'));
    if (!g.dataset.ready) {
      // First placement without a slide; later ones animate.
      requestAnimationFrame(() => {
        if (group.current) group.current.dataset.ready = "";
      });
    }
  });

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>("a, button");
    if (target && thumb.current && group.current?.contains(target)) place(thumb.current, target);
  };

  return (
    <div ref={group} className={cn("seg", className)} role="group" aria-label={label} onClickCapture={onClick}>
      <span ref={thumb} className="thumb" aria-hidden="true" />
      {children}
    </div>
  );
}
