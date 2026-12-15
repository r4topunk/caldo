import { updateOrgAction } from "@/app/(app)/admin/actions";
import type { OrgSettings } from "@/contracts";
import type { Locale } from "@/i18n/locale";
import { ActionForm, Select, SubmitButton } from "./forms";
import { adminWords } from "./words";

/** IANA zones the runtime knows, with the current one kept even if the list lacks it. */
function timezones(current: string): string[] {
  let all: string[] = [];
  try {
    all = Intl.supportedValuesOf("timeZone");
  } catch {
    all = [];
  }
  return all.includes(current) ? all : [current, ...all];
}

/** Organização tab (app-v3.html admin "org" pane): name, timezone, days until a card is stale. */
export function OrgTab({ org, locale }: { org: OrgSettings; locale: Locale }) {
  const w = adminWords(locale);
  const ui = w.ui;
  const staleOptions = Array.from({ length: 30 }, (_, i) => ({ value: String(i + 1), label: w.staleDays(i + 1) }));
  return (
    <div className="panel narrow pad">
      <ActionForm action={updateOrgAction}>
        <dl className="kv wide">
          <dt>
            <label htmlFor="adm-o-name">{ui.name}</label>
          </dt>
          <dd>
            <span className="inp">
              <input id="adm-o-name" name="name" defaultValue={org.name} required maxLength={64} />
            </span>
          </dd>
          <dt>{ui.timezone}</dt>
          <dd>
            <Select
              name="timezone"
              label={ui.timezone}
              defaultValue={org.timezone}
              options={timezones(org.timezone).map((z) => ({ value: z, label: z }))}
            />
          </dd>
          <dt>{ui.staleAfter}</dt>
          <dd>
            <Select
              name="stale_days"
              label={ui.staleAfter}
              defaultValue={String(org.stale_days)}
              options={staleOptions}
            />
          </dd>
        </dl>
        <div className="adm-acts">
          <SubmitButton pending={ui.saving}>{ui.save}</SubmitButton>
        </div>
      </ActionForm>
    </div>
  );
}
