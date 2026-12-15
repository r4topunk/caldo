"use client";

import { useCopy } from "@/components/copy-button";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";

/** The mock's `.url` block: a value in monospace with a copy button. */
export function CopyBlock({ value, label, locale }: { value: string; label?: string; locale: Locale }) {
  const { copied, copy } = useCopy();
  const m = messages(locale).common;
  return (
    <div className="url">
      <span>{value}</span>
      <button type="button" onClick={() => copy(value)} aria-live="polite">
        {copied ? m.copied : (label ?? m.copy)}
      </button>
    </div>
  );
}
