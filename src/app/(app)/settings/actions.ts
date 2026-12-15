"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { requireUser } from "@/app/_lib/session";
import { SetLocaleInput } from "@/contracts";
import { LOCALE_COOKIE, LOCALE_MAX_AGE } from "@/i18n/locale";
import { secureCookies } from "@/server/auth/config";
import { setLocale } from "@/services/settings";

/**
 * Stores the person's UI language, mirrors it in the locale cookie (loading and error states read
 * it in the browser) and re-renders the page in the new language. A missing or unknown value (a
 * stale or hand-made form) changes nothing.
 */
export async function setLocaleAction(form: FormData): Promise<void> {
  const input = SetLocaleInput.safeParse({ locale: form.get("locale") });
  if (!input.success) return;
  const { ctx } = await requireUser();
  const { locale } = await setLocale(ctx, input.data);
  (await cookies()).set(LOCALE_COOKIE, locale, {
    sameSite: "lax",
    secure: secureCookies(),
    path: "/",
    maxAge: LOCALE_MAX_AGE,
  });
  refresh();
}
