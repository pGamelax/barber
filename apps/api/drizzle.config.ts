import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/infra/db/schema/index.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.MIGRATOR_DATABASE_URL ?? "postgres://localhost/barber" },
  strict: true,
});
