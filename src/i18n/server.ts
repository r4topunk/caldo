/**
 * The request's UI locale for server components, server actions and `generateMetadata`. Reads the
 * session (call inside a <Suspense> boundary, cacheComponents is on): the signed-in user's stored
 * choice wins; without a session, the locale cookie; else the default.
 */
import { cookies } from "next/headers";
import { cache } from "react";
import { currentUser } from "@/app/_lib/session";
import { LOCALE_COOKIE, parseLocale, type Locale } from "./locale";

export const getLocale = cache(async (): Promise<Locale> => {
  const session = await currentUser();
  if (session) return parseLocale(session.user.locale);
  return parseLocale((await cookies()).get(LOCALE_COOKIE)?.value);
});
