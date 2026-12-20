#!/usr/bin/env node
/**
 * CI guard for Prisma schema changes (see .github/workflows/ci.yml).
 *
 * 1. Fails if prisma/schema.prisma changed but no new migration folder was added.
 * 2. If new migrations were added, prints a loud warning listing them: Vercel
 *    builds do NOT run `prisma migrate deploy`, so they must be applied to
 *    production by hand before (or as) the PR merges. Merging PR #15 without
 *    doing that broke the rebuild cron.
 *
 * Usage: node scripts/check-migrations.mjs <base-ref>   (default: origin/main)
 */
import { execSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const base = process.argv[2] || "origin/main";
const changed = execSync(`git diff --name-status ${base}...HEAD`, { encoding: "utf8" })
  .trim()
  .split("\n")
  .filter(Boolean)
  .map((line) => {
    const [status, ...rest] = line.split("\t");
    return { status, file: rest[rest.length - 1] };
  });

const schemaChanged = changed.some((c) => c.file === "prisma/schema.prisma");
const newMigrations = [
  ...new Set(
    changed
      .filter((c) => c.status.startsWith("A") && /^prisma\/migrations\/[^/]+\/migration\.sql$/.test(c.file))
      .map((c) => c.file.split("/")[2])
  ),
];

const summary = (text) => {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n");
};

if (schemaChanged && newMigrations.length === 0) {
  const msg =
    "prisma/schema.prisma changed but no migration was added. Create one with `npx prisma migrate dev --create-only --name <change>` (against a dev database, not production).";
  console.log(`::error file=prisma/schema.prisma::${msg}`);
  summary(`### ❌ Schema changed without a migration\n\n${msg}`);
  process.exit(1);
}

if (newMigrations.length > 0) {
  const list = newMigrations.map((m) => `- \`${m}\``).join("\n");
  const msg = `This PR adds ${newMigrations.length} migration(s): ${newMigrations.join(", ")}. Vercel does not run migrations — run \`npm run db:migrate\` against production (DIRECT_URL) before or as this merges.`;
  console.log(`::warning file=prisma/schema.prisma::${msg}`);
  summary(
    `### ⚠️ Production migration required\n\n${list}\n\nVercel builds skip \`prisma migrate deploy\`. Before merging to \`main\`, run:\n\n\`\`\`sh\nnpm run db:migrate   # with production DIRECT_URL\n\`\`\``
  );
} else {
  console.log("No schema changes.");
}
