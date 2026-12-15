/**
 * Auth settings, read lazily at request time (never at import or build time).
 */
import { requireEnv } from "@/lib/env";

export const SESSION_COOKIE = "caldo_session";
export const STATE_COOKIE = "caldo_oauth_state";
export const STATE_TTL_SECONDS = 10 * 60;
/** Where the browser lands after logging in. */
export const AFTER_LOGIN_PATH = "/feed";

export function sessionSecret(): string {
  return requireEnv("SESSION_SECRET");
}

/** Public origin of the app (APP_URL), for example `http://localhost:3000`. */
export function appOrigin(): string {
  return new URL(requireEnv("APP_URL")).origin;
}

export function githubOAuthConfig() {
  return {
    clientId: requireEnv("GITHUB_CLIENT_ID"),
    clientSecret: requireEnv("GITHUB_CLIENT_SECRET"),
    redirectUri: `${appOrigin()}/auth/github/callback`,
  };
}

/** Cookies get the Secure flag in production only, so http://localhost works in development. */
export function secureCookies(): boolean {
  return process.env.NODE_ENV === "production";
}
