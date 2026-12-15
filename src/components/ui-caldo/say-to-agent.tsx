"use client";

import { CheckIcon, CopyIcon, MessageSquareIcon } from "lucide-react";
import { useCopy } from "@/components/copy-button";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";
import { cn } from "@/lib/utils";

function Phrase({ text, locale }: { text: string; locale: Locale }) {
  const { copied, copy } = useCopy();
  const m = messages(locale).say;
  return (
    <button type="button" className={cn("ph", copied && "ok")} onClick={() => copy(text)} title={m.copy}>
      <span>{text}</span>
      {copied ? <CheckIcon className="g" aria-hidden="true" /> : <CopyIcon className="g" aria-hidden="true" />}
      <span className="vh" aria-live="polite">
        {copied ? m.copied : ""}
      </span>
    </button>
  );
}

/**
 * "Diga ao seu agente" (app-v3.html `.say`): where a button would be, neutral phrases to copy and
 * say to the agent. No form edits a card.
 */
export function SayToAgent({ phrases, locale }: { phrases: string[]; locale: Locale }) {
  return (
    <div className="say">
      <MessageSquareIcon className="g" aria-hidden="true" />
      {messages(locale).say.tellAgent}
      {phrases.map((p) => (
        <Phrase key={p} text={p} locale={locale} />
      ))}
    </div>
  );
}
