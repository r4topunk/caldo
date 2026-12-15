/**
 * `pnpm db:seed`: seeds DATABASE_URL (loaded lazily from .env.local when present) with the
 * organization, projects and admin in seed.json (or SEED_FILE). Copy seed.example.json to start.
 */
import { getDb } from "../src/db/client";
import { seed } from "../src/db/seed";
import { readSeedConfig, seedConfigPath } from "./seed-config";

const config = readSeedConfig();
if (!config) {
  console.error(`db:seed: ${seedConfigPath()} not found. Copy seed.example.json to seed.json and edit it.`);
  process.exit(1);
}

seed(getDb(), config)
  .then(() => {
    console.log("db:seed: done.");
    process.exit(0);
  })
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
