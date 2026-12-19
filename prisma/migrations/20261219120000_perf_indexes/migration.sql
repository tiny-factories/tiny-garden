-- Performance indexes (Dec 2026 audit). Additive only; safe to run on a live database.
CREATE INDEX IF NOT EXISTS "Site_userId_createdAt_idx" ON "Site"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "Site_featured_published_idx" ON "Site"("featured", "published");
CREATE INDEX IF NOT EXISTS "Site_published_id_idx" ON "Site"("published", "id");
CREATE INDEX IF NOT EXISTS "User_stripeCustomerId_idx" ON "User"("stripeCustomerId");
