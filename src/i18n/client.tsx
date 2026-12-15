"use client";

import { useEffect, useSyncExternalStore } from "react";
import { DEFAULT_LOCALE, LOCALE_TAGS, localeCookieUpdate, localeFromCookieHeader, type Locale } from "./locale";

const noop = () => () => {};

/**
 * The locale cookie, for client components that render without server data: Suspense fallbacks of
 * the static shell and error boundaries. The server snapshot is the default, so hydration matches
 * and the text switches right after.
 */
export function useCookieLocale(): Locale {
  return useSyncExternalStore(
    noop,
    () => localeFromCookieHeader(document.cookie),
    () => DEFAULT_LOCALE,
  );
}

/** Sets `<html lang>` to the page's locale (the root layout is static and says pt-BR). */
export function HtmlLang({ locale }: { locale: Locale }) {
  useEffect(() => {
    document.documentElement.lang = LOCALE_TAGS[locale];
  }, [locale]);
  return null;
}

/**
 * Re-syncs the locale cookie with the signed-in user's stored choice (`locale` from the server).
 * The cookie is written at login and on a change in Configurações; without this, another browser
 * or device keeps the old value and its loading states and error pages show the old language.
 */
export function LocaleCookieSync({ locale }: { locale: Locale }) {
  useEffect(() => {
    const update = localeCookieUpdate(document.cookie, locale, process.env.NODE_ENV === "production");
    if (update) document.cookie = update;
  }, [locale]);
  return null;
}
