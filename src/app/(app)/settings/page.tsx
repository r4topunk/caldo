import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/app/_lib/session";
import { LoadingNote } from "@/components/fallbacks";
import { LanguageForm } from "@/components/settings/language-form";
import { GroupHeader, PageHead } from "@/components/ui-caldo";
import { messages, pageTitle } from "@/i18n/messages";
import { getLocale } from "@/i18n/server";
import { setLocaleAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: pageTitle(await getLocale(), "settings") };
}

/** /settings (Configurações): the person's own settings. For now, the UI language. */
export default function SettingsPage() {
  return (
    <Suspense fallback={<LoadingNote head="settings" />}>
      <SettingsContent />
    </Suspense>
  );
}

async function SettingsContent() {
  await requireUser();
  const locale = await getLocale();
  const m = messages(locale).settings;
  return (
    <>
      <PageHead title={m.title} sub={m.sub} />
      <section className="grp" aria-labelledby="set-lang">
        <GroupHeader label={<span id="set-lang">{m.language}</span>} locale={locale} />
        <div className="panel pad">
          <LanguageForm current={locale} action={setLocaleAction} />
          <p className="note">{m.languageHint}</p>
        </div>
      </section>
    </>
  );
}
