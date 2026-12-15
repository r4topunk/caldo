/**
 * UI languages. PT-BR is the default; a person picks English in Configurações (stored on the user,
 * mirrored in a cookie so loading states and error pages can read it in the browser). Pure: safe on
 * server and client.
 */
export const LOCALES = ["pt", "en"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "pt";

/** Mirror of the user's choice, readable by client components (skeletons, error boundaries). */
export const LOCALE_COOKIE = "caldo_locale";
export const LOCALE_MAX_AGE = 60 * 60 * 24 * 365;

/**
 * The `document.cookie` assignment that mirrors `locale` in the browser, with the attributes the
 * login route uses (path /, one year, SameSite=Lax, Secure in production); or null when `current`
 * (a `Cookie` header value) already carries it. The signed-in shell calls it so a language changed
 * on another browser reaches this one's loading and error states.
 */
export function localeCookieUpdate(current: string | null | undefined, locale: Locale, secure: boolean): string | null {
  if (cookieValue(current, LOCALE_COOKIE) === locale) return null;
  return `${LOCALE_COOKIE}=${locale}; path=/; max-age=${LOCALE_MAX_AGE}; samesite=lax${secure ? "; secure" : ""}`;
}

function cookieValue(header: string | null | undefined, name: string): string | null {
  for (const part of (header ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

/** BCP 47 tag of each locale, for `Intl` and `<html lang>`. */
export const LOCALE_TAGS: Record<Locale, string> = { pt: "pt-BR", en: "en" };

/** Each language in its own name (the selector shows these). */
export const LOCALE_NAMES: Record<Locale, string> = { pt: "Português", en: "English" };

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** A stored or sent value as a locale; anything unknown is the default. */
export function parseLocale(value: string | null | undefined): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

/** The locale from a `Cookie` header value (`document.cookie` or a request header). */
export function localeFromCookieHeader(header: string | null | undefined): Locale {
  return parseLocale(cookieValue(header, LOCALE_COOKIE));
}
