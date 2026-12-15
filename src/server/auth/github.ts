/**
 * GitHub OAuth HTTP calls. `fetch` is injected so tests run without network.
 */
import { z } from "zod";
import type { GithubProfile } from "@/services/users";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class GithubAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GithubAuthError";
  }
}

export const GITHUB_AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
export const GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token";
export const GITHUB_USER_URL = "https://api.github.com/user";

export function authorizeUrl(input: { clientId: string; redirectUri: string; state: string }): string {
  const url = new URL(GITHUB_AUTHORIZE_URL);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("state", input.state);
  url.searchParams.set("allow_signup", "false");
  return url.toString();
}

const TokenResponse = z.object({ access_token: z.string().min(1) });

const UserResponse = z.object({
  id: z.number().int().positive(),
  login: z.string().min(1),
  name: z.string().nullish(),
  avatar_url: z.string().nullish(),
});

export async function exchangeCode(
  fetchFn: FetchLike,
  input: { clientId: string; clientSecret: string; code: string; redirectUri: string },
): Promise<string> {
  const res = await fetchFn(GITHUB_TOKEN_URL, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: input.clientId,
      client_secret: input.clientSecret,
      code: input.code,
      redirect_uri: input.redirectUri,
    }),
  });
  if (!res.ok) throw new GithubAuthError(`token exchange failed with HTTP ${res.status}`);
  // GitHub answers 200 with `{ error }` for a bad or expired code.
  const parsed = TokenResponse.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new GithubAuthError("token exchange returned no access_token");
  return parsed.data.access_token;
}

export async function fetchGithubUser(fetchFn: FetchLike, accessToken: string): Promise<GithubProfile> {
  const res = await fetchFn(GITHUB_USER_URL, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${accessToken}`,
      "User-Agent": "caldo",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  if (!res.ok) throw new GithubAuthError(`user lookup failed with HTTP ${res.status}`);
  const parsed = UserResponse.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new GithubAuthError("user lookup returned an unexpected body");
  return parsed.data;
}
