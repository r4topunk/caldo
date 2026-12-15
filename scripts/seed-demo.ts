/**
 * `pnpm db:seed:demo`: LOCAL DEVELOPMENT ONLY. Seeds DATABASE_URL (from .env.local when present)
 * with the demo week in src/db/seed-demo.ts. When seed.json (or SEED_FILE) exists, its admin
 * replaces the first demo person, so your GitHub login attaches to the seeded admin. Refuses to run when NODE_ENV=production.
 */
import { getDb } from "../src/db/client";
import { seedDemo } from "../src/db/seed-demo";
import { readSeedConfig } from "./seed-config";

if (process.env.NODE_ENV === "production") {
  console.error("db:seed:demo is local tooling and refuses to run with NODE_ENV=production.");
  process.exit(1);
}

seedDemo(getDb(), new Date(), readSeedConfig()?.admin)
  .then(({ cardsCreated, cardsSkipped }) => {
    console.log(`db:seed:demo: done (${cardsCreated} cards created, ${cardsSkipped} already present).`);
    process.exit(0);
  })
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
