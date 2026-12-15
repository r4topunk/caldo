"use server";

import { refresh } from "next/cache";
import { requireUser } from "@/app/_lib/session";
import {
  CreateTokenInput,
  DisconnectInput,
  parseInput,
  RenameConnectionInput,
  RevokeTokenInput,
} from "@/contracts";
import { isCaldoError } from "@/domain/errors";
import { getLocale } from "@/i18n/server";
import { messages } from "@/i18n/messages";
import { appOrigin } from "@/server/auth/config";
import { disconnect, renameConnection } from "@/services/connections";
import { createToken, revokeToken } from "@/services/tokens";

export type CreateTokenState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "created"; name: string; secret: string; mcpUrl: string };

function text(form: FormData, name: string): string | undefined {
  const value = form.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** Creates a token through the same service as POST /api/v1/me/tokens. The secret is returned once. */
export async function createTokenAction(
  _prev: CreateTokenState,
  form: FormData,
): Promise<CreateTokenState> {
  const { ctx } = await requireUser();
  try {
    const input = parseInput(CreateTokenInput, {
      name: text(form, "name"),
      client_label: text(form, "client_label"),
    });
    const { token, secret } = await createToken(ctx, input);
    refresh();
    return { status: "created", name: token.name, secret, mcpUrl: `${appOrigin()}/mcp` };
  } catch (e) {
    if (isCaldoError(e)) {
      const t = messages(await getLocale()).tokens;
      const missing = e.missing?.length
        ? t.fill(e.missing.map((f) => (f === "name" ? t.fieldName : t.fieldClient)))
        : null;
      return { status: "error", message: missing ?? e.message };
    }
    throw e;
  }
}

/** Revokes one of the user's tokens through the same service as DELETE /api/v1/me/tokens/:id. */
export async function revokeTokenAction(form: FormData): Promise<void> {
  const { ctx } = await requireUser();
  const input = parseInput(RevokeTokenInput, { id: form.get("id") });
  await revokeToken(ctx, input);
  refresh();
}

/** Ends one of the user's agent connections and revokes its OAuth tokens. */
export async function disconnectAction(form: FormData): Promise<void> {
  const { ctx } = await requireUser();
  const input = parseInput(DisconnectInput, { id: form.get("id") });
  await disconnect(ctx, input);
  refresh();
}

/** Renames one of the user's agent connections (the nickname that tells two accounts apart). */
export async function renameConnectionAction(form: FormData): Promise<void> {
  const { ctx } = await requireUser();
  const input = parseInput(RenameConnectionInput, { id: form.get("id"), nickname: form.get("nickname") });
  await renameConnection(ctx, input);
  refresh();
}
