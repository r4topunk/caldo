import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./src/db/migrations",
  casing: "snake_case",
  // Read lazily: only db:migrate needs it, generate and check do not.
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
});
