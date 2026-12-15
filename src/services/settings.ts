/** Personal settings of the acting person: the UI language (Configurações). */
import { and, eq } from "drizzle-orm";
import type { SetLocaleInput } from "@/contracts";
import { user } from "@/db/schema";
import { notFound } from "@/domain/errors";
import { parseLocale, type Locale } from "@/i18n/locale";
import type { Ctx } from "./context";

/** Stores the actor's UI language. Each person changes only their own. */
export async function setLocale(ctx: Ctx, input: SetLocaleInput): Promise<{ locale: Locale }> {
  const [row] = await ctx.db
    .update(user)
    .set({ locale: input.locale })
    .where(and(eq(user.id, ctx.actor.userId), eq(user.organizationId, ctx.actor.organizationId)))
    .returning({ locale: user.locale });
  if (!row) throw notFound("Person not found.");
  return { locale: parseLocale(row.locale) };
}

/** The actor's stored UI language (PT-BR when unset). */
export async function getLocaleSetting(ctx: Ctx): Promise<{ locale: Locale }> {
  const [row] = await ctx.db
    .select({ locale: user.locale })
    .from(user)
    .where(and(eq(user.id, ctx.actor.userId), eq(user.organizationId, ctx.actor.organizationId)));
  if (!row) throw notFound("Person not found.");
  return { locale: parseLocale(row.locale) };
}
