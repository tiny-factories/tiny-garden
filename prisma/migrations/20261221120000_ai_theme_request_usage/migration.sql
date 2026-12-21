-- Token usage and estimated cost per AI theme request (Admin → Usage). Additive only:
-- every new column is nullable or has a default, so code that predates it keeps working.
ALTER TABLE "AiThemeRequest" ADD COLUMN IF NOT EXISTS "exempt" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "AiThemeRequest" ADD COLUMN IF NOT EXISTS "template" TEXT;
ALTER TABLE "AiThemeRequest" ADD COLUMN IF NOT EXISTS "model" TEXT;
ALTER TABLE "AiThemeRequest" ADD COLUMN IF NOT EXISTS "status" TEXT;
ALTER TABLE "AiThemeRequest" ADD COLUMN IF NOT EXISTS "inputTokens" INTEGER;
ALTER TABLE "AiThemeRequest" ADD COLUMN IF NOT EXISTS "outputTokens" INTEGER;
ALTER TABLE "AiThemeRequest" ADD COLUMN IF NOT EXISTS "cacheReadTokens" INTEGER;
ALTER TABLE "AiThemeRequest" ADD COLUMN IF NOT EXISTS "cacheWriteTokens" INTEGER;
ALTER TABLE "AiThemeRequest" ADD COLUMN IF NOT EXISTS "costMicros" INTEGER;
ALTER TABLE "AiThemeRequest" ADD COLUMN IF NOT EXISTS "durationMs" INTEGER;
CREATE INDEX IF NOT EXISTS "AiThemeRequest_createdAt_idx" ON "AiThemeRequest"("createdAt");
