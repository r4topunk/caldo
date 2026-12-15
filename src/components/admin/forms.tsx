"use client";

import { ChevronDownIcon } from "lucide-react";
import { Fragment, useActionState, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { AdminActionState } from "@/app/(app)/admin/actions";
import type { Locale } from "@/i18n/locale";
import { cn } from "@/lib/utils";
import { adminWords } from "./words";

type Action = (prev: AdminActionState, form: FormData) => Promise<AdminActionState>;

/**
 * A form posting to an Administração server action. The domain error message shows right after
 * the controls; `confirm` asks before submitting (removals).
 */
export function ActionForm({
  action,
  className,
  confirm,
  children,
}: {
  action: Action;
  className?: string;
  confirm?: string;
  children: ReactNode;
}) {
  const [state, formAction] = useActionState(action, { status: "idle" });
  return (
    <form
      action={formAction}
      className={cn("adm-form", className)}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {/* Remount the controls after a success, so pickers and inputs start empty again. */}
      <Fragment key={state.status === "ok" ? state.at : 0}>{children}</Fragment>
      {state.status === "error" ? (
        <span className="adm-err" role="alert">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}

/** Submit button that disables itself while its form is pending. */
export function SubmitButton({
  children,
  pending: pendingLabel,
  className = "btn",
  ...rest
}: {
  children: ReactNode;
  pending?: ReactNode;
  className?: string;
  name?: string;
  value?: string;
  "aria-label"?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} {...rest}>
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  );
}

/** A `.sel` select that submits its form on change (role pickers). */
export function AutoSelect({
  name,
  label,
  defaultValue,
  options,
}: {
  name: string;
  label: string;
  defaultValue: string;
  options: { value: string; label: string }[];
}) {
  const { pending } = useFormStatus();
  return (
    <span className="sel">
      <select
        name={name}
        aria-label={label}
        defaultValue={defaultValue}
        disabled={pending}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDownIcon className="g" aria-hidden="true" />
    </span>
  );
}

/** Plain `.sel` select, submitted with its form. */
export function Select({
  name,
  label,
  defaultValue,
  options,
}: {
  name: string;
  label: string;
  defaultValue?: string;
  options: { value: string; label: string }[];
}) {
  return (
    <span className="sel">
      <select name={name} aria-label={label} defaultValue={defaultValue}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDownIcon className="g" aria-hidden="true" />
    </span>
  );
}

/**
 * The mock's "Projetos BIRCH, SOLAR" filter button: a disclosure with one checkbox per project,
 * submitted as repeated `projects` fields.
 */
export function ProjectPicker({ projects, locale }: { projects: { slug: string; name: string }[]; locale: Locale }) {
  const ui = adminWords(locale).ui;
  const [picked, setPicked] = useState<string[]>([]);
  const names = projects.filter((p) => picked.includes(p.slug)).map((p) => p.name);
  return (
    <details className="adm-pick">
      <summary className={cn("fb", picked.length > 0 && "on")}>
        {ui.projects}
        {names.length > 0 ? <b>{names.join(", ")}</b> : null}
        <ChevronDownIcon className="g" aria-hidden="true" />
      </summary>
      <div className="adm-pop">
        {projects.length === 0 ? <span className="mut">{ui.pickerNone}</span> : null}
        {projects.map((p) => (
          <label key={p.slug}>
            <input
              type="checkbox"
              name="projects"
              value={p.slug}
              checked={picked.includes(p.slug)}
              onChange={(e) =>
                setPicked((cur) => (e.target.checked ? [...cur, p.slug] : cur.filter((s) => s !== p.slug)))
              }
            />
            {p.name}
          </label>
        ))}
      </div>
    </details>
  );
}
