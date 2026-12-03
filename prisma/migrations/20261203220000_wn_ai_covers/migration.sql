-- Phase 6 (AI catalog cover images). Additive only: new enums and tables, two new columns with defaults.

-- CreateEnum
CREATE TYPE "WnCoverStatus" AS ENUM ('QUEUED', 'RUNNING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "WnCoverChoice" AS ENUM ('NONE', 'GENERATED', 'ORIGINAL');

-- AlterTable
ALTER TABLE "WnSetting" ADD COLUMN     "coverCandidateKey" TEXT;

-- AlterTable
ALTER TABLE "WnItem" ADD COLUMN     "approvedCoverId" TEXT,
ADD COLUMN     "coverChoice" "WnCoverChoice" NOT NULL DEFAULT 'NONE';

-- CreateTable
CREATE TABLE "WnPromptVersion" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WnPromptVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WnBakeoff" (
    "id" TEXT NOT NULL,
    "itemIds" TEXT[],
    "candidateKeys" TEXT[],
    "winnerKey" TEXT,
    "chosenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WnBakeoff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WnCover" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "bakeoffId" TEXT,
    "candidateKey" TEXT NOT NULL,
    "endpointId" TEXT NOT NULL,
    "promptVersionId" TEXT NOT NULL,
    "status" "WnCoverStatus" NOT NULL DEFAULT 'QUEUED',
    "falRequestId" TEXT,
    "b2Key" TEXT,
    "contentType" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "estCostUsd" DECIMAL(8,4),
    "durationMs" INTEGER,
    "inferenceMs" INTEGER,
    "colorDeltaE" DOUBLE PRECISION,
    "rating" INTEGER,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "WnCover_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WnPromptVersion_version_key" ON "WnPromptVersion"("version");

-- CreateIndex
CREATE INDEX "WnCover_itemId_idx" ON "WnCover"("itemId");

-- CreateIndex
CREATE INDEX "WnCover_bakeoffId_idx" ON "WnCover"("bakeoffId");

-- CreateIndex
CREATE INDEX "WnCover_status_idx" ON "WnCover"("status");

-- AddForeignKey
ALTER TABLE "WnCover" ADD CONSTRAINT "WnCover_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "WnItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WnCover" ADD CONSTRAINT "WnCover_bakeoffId_fkey" FOREIGN KEY ("bakeoffId") REFERENCES "WnBakeoff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WnCover" ADD CONSTRAINT "WnCover_promptVersionId_fkey" FOREIGN KEY ("promptVersionId") REFERENCES "WnPromptVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

