"use client";

import { useActionState } from "react";
import type { CreateTokenState } from "@/app/(app)/settings/agents/actions";
import { CopyBlock } from "@/components/agents/copy-block";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/i18n/messages";
import { mcpConfigSnippet } from "./mcp-config";

type Action = (prev: CreateTokenState, form: FormData) => Promise<CreateTokenState>;

/**
 * Create form (Agentes, Tokens; Administração for an agent member); after success shows the secret
 * once plus a ready MCP config. `clientDefault` makes the client label optional (the server fills it).
 */
export function CreateTokenForm({
  action,
  locale,
  hidden,
  clientDefault,
}: {
  action: Action;
  locale: Locale;
  hidden?: Record<string, string>;
  clientDefault?: string;
}) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" });
  const t = messages(locale).tokens;

  return (
    <div className="pad token-new">
      <form action={formAction} className="filt">
        {Object.entries(hidden ?? {}).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <label className="inp">
          <span className="vh">{t.name}</span>
          <input name="name" required maxLength={64} placeholder={t.namePlaceholder} autoComplete="off" />
        </label>
        <label className="inp">
          <span className="vh">{t.clientLabel}</span>
          <input
            name="client_label"
            required={clientDefault === undefined}
            maxLength={64}
            pattern="[a-z0-9][a-z0-9._\-]{0,63}"
            title={t.clientTitle}
            placeholder={clientDefault ?? t.clientPlaceholder}
            autoComplete="off"
          />
        </label>
        <button type="submit" className="btn" disabled={pending}>
          {pending ? t.creating : t.create}
        </button>
      </form>

      {state.status === "error" ? (
        <p role="alert" className="note">
          {state.message}
        </p>
      ) : null}

      {state.status === "created" ? (
        <div className="token-secret">
          <p className="note">{t.created(state.name)}</p>
          <CopyBlock value={state.secret} label={t.copyToken} locale={locale} />
          <p className="note">{t.configTitle}</p>
          <CopyBlock value={mcpConfigSnippet(state.mcpUrl, state.secret)} label={t.copyConfig} locale={locale} />
        </div>
      ) : null}
    </div>
  );
}
