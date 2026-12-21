-- CreateTable
CREATE TABLE IF NOT EXISTS "UsageSnapshot" (
    "day" DATE NOT NULL,
    "users" INTEGER NOT NULL,
    "sites" INTEGER NOT NULL,
    "publishedSites" INTEGER NOT NULL,
    "proSubscriptions" INTEGER NOT NULL,
    "dbBytes" BIGINT NOT NULL,
    "blobBytes" BIGINT,
    "blobFiles" INTEGER,
    "leftoverBytes" BIGINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsageSnapshot_pkey" PRIMARY KEY ("day")
);
