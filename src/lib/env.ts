/**
 * Lazy environment access. Nothing here runs at import or build time:
 * call it inside a request handler, a script or a factory, never at module top level.
 */
export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Missing environment variable ${name}. Set it in .env.local (see .env.example).`,
    );
  }
  return value;
}
