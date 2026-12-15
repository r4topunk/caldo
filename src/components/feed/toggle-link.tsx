"use client";

import Link from "next/link";
import type { ComponentProps, KeyboardEvent, MouseEvent } from "react";
import { FEED_TRANSITION } from "./density";

type Props = Omit<ComponentProps<typeof Link>, "href" | "role"> & {
  href: string;
  /** A toggle: exposed as a pressed button. */
  pressed?: boolean;
  /** After the click, move focus to the first element matching this selector. */
  focusAfter?: string;
};

/**
 * A link that changes the feed's URL state (period, filters). A real link, so it works without
 * JS; with JS it navigates in place (no scroll), keeps focus, and a toggle answers Space like a
 * button. The navigation carries the feed transition type, so the timeline's rows glide to the new
 * state (activity-row.tsx).
 */
export function ToggleLink({ href, pressed, focusAfter, onClick, onKeyDown, ...rest }: Props) {
  const toggle = pressed !== undefined;
  return (
    <Link
      {...rest}
      href={href}
      scroll={false}
      prefetch={false}
      transitionTypes={[FEED_TRANSITION]}
      {...(toggle ? { role: "button", "aria-pressed": pressed } : {})}
      onKeyDown={(e: KeyboardEvent<HTMLAnchorElement>) => {
        onKeyDown?.(e);
        if (toggle && e.key === " ") {
          e.preventDefault();
          e.currentTarget.click();
        }
      }}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e);
        if (focusAfter) {
          const target = document.querySelector<HTMLElement>(focusAfter);
          if (target && target !== e.currentTarget) target.focus();
        }
      }}
    />
  );
}
