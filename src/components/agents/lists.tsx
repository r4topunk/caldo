/** Rows of the Agentes screen (app-v3.html `.conn`): connected agents and personal tokens. */
import { relativeTime } from "@/components/feed/format";
import { clientName } from "@/components/shell/client-name";
import { CONNECTION_NICKNAME_MAX, type ConnectionOutput, type TokenOutput } from "@/contracts";
import { LOCALE_TAGS, type Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";

type FormAction = (form: FormData) => Promise<void>;

/** "3 nov" in the organization's timezone. */
export function shortDay(iso: string, locale: Locale, timeZone = "America/Sao_Paulo"): string {
  const parts = new Intl.DateTimeFormat(LOCALE_TAGS[locale], { day: "numeric", month: "short", timeZone }).formatToParts(
    new Date(iso),
  );
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  const month = (parts.find((p) => p.type === "month")?.value ?? "").replace(".", "");
  return locale === "en" ? `${month} ${day}` : `${day} ${month}`;
}

/** Display name: the known product name for the label, otherwise the name the client registered. */
function connectionName(c: ConnectionOutput, locale: Locale): string {
  const known = clientName(c.client_label, locale);
  return known === c.client_label ? c.client_name : known;
}

export function ConnectionList({
  connections,
  now,
  action,
  rename,
  locale,
}: {
  connections: ConnectionOutput[];
  now: Date;
  action: FormAction;
  rename: FormAction;
  locale: Locale;
}) {
  const t = messages(locale).agents;
  if (connections.length === 0) {
    return (
      <div className="panel">
        <div className="conn">
          <span className="mut">{t.none}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="panel">
      {connections.map((c) => (
        <div className="conn" key={c.id}>
          <i className="dot" aria-hidden />
          <div>
            <div className="nm">{c.nickname ?? connectionName(c, locale)}</div>
            <div className="mut">
              {c.nickname ? `${connectionName(c, locale)}, ` : ""}
              {t.since(shortDay(c.connected_at, locale))}
            </div>
          </div>
          <div className="end">
            <span>{c.last_used_at ? t.lastUsed(relativeTime(c.last_used_at, now, locale)) : t.unused}</span>
            <details className="rename">
              <summary>{t.rename}</summary>
              <form action={rename} className="filt">
                <input type="hidden" name="id" value={c.id} />
                <label className="inp">
                  <span className="vh">{t.nicknameLabel}</span>
                  <input
                    name="nickname"
                    required
                    maxLength={CONNECTION_NICKNAME_MAX}
                    defaultValue={c.nickname ?? connectionName(c, locale)}
                    autoComplete="off"
                  />
                </label>
                <button type="submit" className="btn sec">
                  {t.save}
                </button>
              </form>
            </details>
            <form action={action}>
              <input type="hidden" name="id" value={c.id} />
              <button type="submit">{t.disconnect}</button>
            </form>
          </div>
        </div>
      ))}
    </div>
  );
}

export function TokenList({
  tokens,
  now,
  action,
  hidden,
  locale,
}: {
  tokens: TokenOutput[];
  now: Date;
  action: FormAction;
  /** Extra fields posted with each revoke (Administração: the agent's handle). */
  hidden?: Record<string, string>;
  locale: Locale;
}) {
  if (tokens.length === 0) return null;
  const t = messages(locale).agents;
  return (
    <div className="panel">
      {tokens.map((tk) => (
        <div className="conn" key={tk.id}>
          <div>
            <div className="nm">{tk.name}</div>
            <div className="mut">
              <span className="mono">{tk.prefix}…</span> {tk.client_label ? `${tk.client_label}, ` : ""}
              {t.createdOn(shortDay(tk.created_at, locale))}
            </div>
          </div>
          <div className="end">
            <span>{tk.last_used_at ? t.used(relativeTime(tk.last_used_at, now, locale)) : t.neverUsed}</span>
            <form action={action}>
              <input type="hidden" name="id" value={tk.id} />
              {Object.entries(hidden ?? {}).map(([name, value]) => (
                <input key={name} type="hidden" name={name} value={value} />
              ))}
              <button type="submit">{t.revoke}</button>
            </form>
          </div>
        </div>
      ))}
    </div>
  );
}
