"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";

/** Copies text to the clipboard; `copied` stays true for a moment after a successful copy. */
export function useCopy(): { copied: boolean; copy: (value: string) => Promise<void> } {
  const [copied, setCopied] = useState(false);

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return { copied, copy };
}

/** Copies `value` to the clipboard and shows "Copiado" for a moment. */
export function CopyButton({ value, label, locale }: { value: string; label?: string; locale: Locale }) {
  const { copied, copy } = useCopy();
  const m = messages(locale).common;

  return (
    <Button type="button" variant="outline" size="sm" onClick={() => copy(value)}>
      {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
      {copied ? m.copied : (label ?? m.copy)}
    </Button>
  );
}
