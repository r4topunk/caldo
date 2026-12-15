"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

/** Submit button of the Entrar/Sair forms: disabled while pending, optional confirm before leaving. */
export function MembershipButton({
  children,
  pending: pendingLabel,
  className,
  confirm,
}: {
  children: ReactNode;
  pending: ReactNode;
  className: string;
  confirm?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={className}
      disabled={pending}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {pending ? pendingLabel : children}
    </button>
  );
}
