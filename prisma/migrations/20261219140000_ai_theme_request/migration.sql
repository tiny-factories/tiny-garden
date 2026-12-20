-- CreateTable
CREATE TABLE "AiThemeRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiThemeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AiThemeRequest_userId_createdAt_idx" ON "AiThemeRequest"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "AiThemeRequest" ADD CONSTRAINT "AiThemeRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
