import { PlugIcon } from "lucide-react";
import Link from "next/link";
import type { Locale } from "@/i18n/locale";
import { meWords } from "./words";

/** Meu dia while the person has no agent connected: in place of "Diga ao seu agente", a way to /connect. */
export function ConnectNotice({ locale }: { locale: Locale }) {
  const ui = meWords(locale).ui;
  return (
    <div className="cta" role="note">
      <PlugIcon className="g" aria-hidden="true" />
      <span>
        <b>{ui.connectTitle}</b> {ui.connectBody}
      </span>
      <Link href="/connect">{ui.connectLink}</Link>
    </div>
  );
}
