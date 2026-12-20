-- Per-site search/AI indexing controls and page language.
ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "noindex" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "allowAiTraining" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "lang" TEXT NOT NULL DEFAULT 'en';
