-- Per-site opt-out from /explore (Settings → "Hide from Explore"). Additive: defaults to
-- listed, so existing sites and code that predates the column are unaffected.
ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "showOnExplore" BOOLEAN NOT NULL DEFAULT true;
