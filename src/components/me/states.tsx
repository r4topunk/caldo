"use client";

import { CircleAlertIcon, RotateCwIcon } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { useCookieLocale } from "@/i18n/client";
import { messages, type Messages } from "@/i18n/messages";

/**
 * A page failed to load: says so, never looks empty, offers a retry. `title` picks the heading in
 * the viewer's language (the locale cookie: error boundaries render without server data).
 */
export function PageError({
  error,
  retry,
  title,
  children,
}: {
  error: unknown;
  retry: () => void;
  title: (m: Messages) => string;
  children?: React.ReactNode;
}) {
  const m = messages(useCookieLocale());
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <>
      {children}
      <div className="err" role="alert">
        <CircleAlertIcon className="ic" aria-hidden="true" />
        <h2>{title(m)}</h2>
        <p>{m.common.serverDown}</p>
        <div className="acts">
          <Button type="button" variant="outline" onClick={() => retry()}>
            <RotateCwIcon data-icon="inline-start" aria-hidden="true" />
            {m.common.retry}
          </Button>
        </div>
      </div>
    </>
  );
}
