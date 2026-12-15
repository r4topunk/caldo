import { beforeEach, describe, expect, it, vi } from "vitest";

const cookieSet = vi.fn();
const setLocale = vi.fn(async (_ctx: unknown, input: { locale: string }) => ({ locale: input.locale }));
const refresh = vi.fn();

vi.mock("next/cache", () => ({ refresh: () => refresh() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: cookieSet }) }));
vi.mock("@/app/_lib/session", () => ({ requireUser: async () => ({ ctx: {} }) }));
vi.mock("@/services/settings", () => ({ setLocale: (ctx: unknown, input: { locale: string }) => setLocale(ctx, input) }));

const { setLocaleAction } = await import("./actions");

function form(locale?: string): FormData {
  const f = new FormData();
  if (locale !== undefined) f.set("locale", locale);
  return f;
}

beforeEach(() => {
  cookieSet.mockClear();
  setLocale.mockClear();
  refresh.mockClear();
});

describe("setLocaleAction (CALDO-37/38)", () => {
  it("ignores a missing or unknown value: nothing stored, no cookie, no error", async () => {
    await expect(setLocaleAction(form())).resolves.toBeUndefined();
    await expect(setLocaleAction(form("fr"))).resolves.toBeUndefined();
    expect(setLocale).not.toHaveBeenCalled();
    expect(cookieSet).not.toHaveBeenCalled();
  });

  it("stores a valid locale and mirrors it with the login route's cookie attributes", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      await setLocaleAction(form("en"));
    } finally {
      vi.unstubAllEnvs();
    }
    expect(setLocale).toHaveBeenCalledWith({}, { locale: "en" });
    expect(cookieSet).toHaveBeenCalledWith("caldo_locale", "en", {
      sameSite: "lax",
      secure: true,
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    expect(refresh).toHaveBeenCalled();
  });
});
