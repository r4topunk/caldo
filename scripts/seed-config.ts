/** Reads the seed config: SEED_FILE, else seed.json at the repository root. */
import { existsSync, readFileSync } from "node:fs";
import { SeedConfig } from "../src/db/seed";

export function seedConfigPath(): string {
  return process.env.SEED_FILE ?? "seed.json";
}

/** The parsed config, or null when the file does not exist. Throws on an invalid file. */
export function readSeedConfig(): SeedConfig | null {
  const path = seedConfigPath();
  if (!existsSync(path)) return null;
  const parsed = SeedConfig.safeParse(JSON.parse(readFileSync(path, "utf8")));
  if (!parsed.success) throw new Error(`${path} is invalid: ${parsed.error.message}`);
  return parsed.data;
}
