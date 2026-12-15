"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import { useCopy } from "@/components/copy-button";
import type { Locale } from "@/i18n/locale";
import { cardsWords } from "./words";

/** "Copiar link da consulta": copies the absolute URL of `href` (the canonical query URL). */
export function CopyQueryLink({ href, locale }: { href: string; locale: Locale }) {
  const { copied, copy } = useCopy();
  const ui = cardsWords(locale).ui;
  return (
    <button
      type="button"
      className="btn sec"
      onClick={() => copy(new URL(href, window.location.origin).toString())}
    >
      {copied ? <CheckIcon className="g" aria-hidden="true" /> : <CopyIcon className="g" aria-hidden="true" />}
      <span aria-live="polite">{copied ? ui.copied : ui.copy}</span>
    </button>
  );
}
