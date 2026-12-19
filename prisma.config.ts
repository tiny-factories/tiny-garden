import { config as loadEnv } from "dotenv";
import { defineConfig } from "prisma/config";

// Prisma 7 no longer reads .env files itself. Mirror scripts/prisma-db-env.cjs:
// .env first, then .env.local overrides. Values already set in the environment win over .env.
loadEnv({ path: ".env", quiet: true });
loadEnv({ path: ".env.local", override: true, quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // Migrations need a direct (non-pooled) connection; fall back to DATABASE_URL locally.
    url: process.env.DIRECT_URL || process.env.DATABASE_URL || "",
  },
});
