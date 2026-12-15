import { describe, expect, it } from "vitest";
import { adminWords } from "@/components/admin/words";
import { cardsWords } from "@/components/cards/words";
import { meWords } from "@/components/me/words";
import { projectWords } from "@/components/project/words";
import { DEFAULT_LOCALE, LOCALE_MAX_AGE, localeCookieUpdate, localeFromCookieHeader, parseLocale } from "./locale";
import { messages, pageTitle } from "./messages";

/** Every leaf of a dictionary as text: functions are called with sample arguments. */
function leaves(value: unknown, path = ""): [string, string][] {
  if (typeof value === "string") return [[path, value]];
  if (typeof value === "function") {
    // An array of one string reads as text, joins, and counts as a number where one is expected.
    const out = (value as (...a: unknown[]) => unknown)(["X"], ["Y"]);
    return leaves(out, `${path}()`);
  }
  if (Array.isArray(value)) return value.flatMap((v, i) => leaves(v, `${path}[${i}]`));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k));
  }
  return [];
}

const shape = (value: unknown) => leaves(value).map(([path]) => path).sort();

// PT-BR letters and words that should never survive in English copy.
const PT_HINTS = /[ãõçáéíóúâêô]|\b(não|você|para|com|sem|de|da|em|uma|ou)\b/i;

const DICTIONARIES = {
  messages,
  admin: adminWords,
  cards: (l: "pt" | "en") => cardsWords(l).ui,
  me: (l: "pt" | "en") => meWords(l).ui,
  project: (l: "pt" | "en") => projectWords(l).ui,
};

describe("UI dictionaries", () => {
  for (const [name, dict] of Object.entries(DICTIONARIES)) {
    it(`${name}: English has the same keys as PT-BR`, () => {
      expect(shape(dict("en"))).toEqual(shape(dict("pt")));
    });

    it(`${name}: English copy has no PT-BR left`, () => {
      const leftovers = leaves(dict("en")).filter(([, text]) => PT_HINTS.test(text));
      expect(leftovers).toEqual([]);
    });
  }

  it("titles pages in the viewer's language", () => {
    expect(pageTitle("pt", "me")).toBe("Meu dia · Caldo");
    expect(pageTitle("en", "me")).toBe("My day · Caldo");
    expect(messages("en").shell.logout).toBe("Sign out");
  });
});

describe("locale", () => {
  it("defaults to PT-BR for anything unknown", () => {
    expect(DEFAULT_LOCALE).toBe("pt");
    expect(parseLocale("en")).toBe("en");
    expect(parseLocale("pt")).toBe("pt");
    expect(parseLocale("fr")).toBe("pt");
    expect(parseLocale(null)).toBe("pt");
  });

  it("reads the locale cookie from a Cookie header", () => {
    expect(localeFromCookieHeader("a=1; caldo_locale=en; b=2")).toBe("en");
    expect(localeFromCookieHeader("caldo_locale=xx")).toBe("pt");
    expect(localeFromCookieHeader("")).toBe("pt");
    expect(localeFromCookieHeader(undefined)).toBe("pt");
  });

  it("re-syncs the cookie with the stored locale only when it differs (CALDO-37/38)", () => {
    // Another browser still has the old value, or none: write the stored one, login-route attributes.
    expect(localeCookieUpdate("a=1; caldo_locale=pt", "en", true)).toBe(
      `caldo_locale=en; path=/; max-age=${LOCALE_MAX_AGE}; samesite=lax; secure`,
    );
    expect(localeCookieUpdate("", "pt", false)).toBe(`caldo_locale=pt; path=/; max-age=${LOCALE_MAX_AGE}; samesite=lax`);
    expect(localeCookieUpdate("caldo_locale=xx", "pt", false)).not.toBeNull();
    // Already in step: nothing to write.
    expect(localeCookieUpdate("a=1; caldo_locale=en", "en", true)).toBeNull();
  });
});
