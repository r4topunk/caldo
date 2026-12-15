import { LOCALE_NAMES, LOCALE_TAGS, LOCALES, type Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";

/**
 * PT | EN as a segmented choice: each option is a submit button of one form, so it works without
 * JS. Each name is written in its own language (and tagged with `lang`), so a person who cannot
 * read the current one still finds theirs.
 */
export function LanguageForm({ current, action }: { current: Locale; action: (form: FormData) => Promise<void> }) {
  return (
    <form action={action}>
      <div className="seg" role="group" aria-label={messages(current).settings.language}>
        {LOCALES.map((l) => (
          <button
            key={l}
            type="submit"
            name="locale"
            value={l}
            lang={LOCALE_TAGS[l]}
            aria-pressed={l === current}
          >
            {LOCALE_NAMES[l]}
          </button>
        ))}
      </div>
    </form>
  );
}
