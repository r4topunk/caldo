import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * White bordered block (app-v3.html `.panel`), with an optional small heading and an alert-colored
 * count ("Pede atenção 3"). `pad` adds the inner padding for free content (logs, key-value lists).
 */
export function Panel({
  title,
  count,
  pad = false,
  className,
  children,
}: {
  title?: ReactNode;
  count?: number;
  pad?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("panel", pad && "pad", className)}>
      {title ? (
        <h2>
          {title}
          {count !== undefined ? <b>{count}</b> : null}
        </h2>
      ) : null}
      {children}
    </section>
  );
}
