-- Phase 3 (push to Whatnot, shows, evergreen items). Additive only: new enums, tables and columns with defaults.

-- CreateEnum
CREATE TYPE "WnPushStatus" AS ENUM ('NONE', 'QUEUED', 'PUSHING', 'PUSHED', 'FAILED');

-- CreateEnum
CREATE TYPE "WnEvergreenKind" AS ENUM ('DIVIDER', 'RANDOM_PULL');

-- AlterTable
ALTER TABLE "WnSetting" ADD COLUMN     "agingDays" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "lastBackupAt" TIMESTAMP(3),
ADD COLUMN     "lastBackupNote" TEXT;

-- AlterTable
ALTER TABLE "WnItem" ADD COLUMN     "originalsDeletedAt" TIMESTAMP(3),
ADD COLUMN     "pushError" TEXT,
ADD COLUMN     "pushRetryAt" TIMESTAMP(3),
ADD COLUMN     "pushStartedAt" TIMESTAMP(3),
ADD COLUMN     "pushStatus" "WnPushStatus" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "pushStep" TEXT,
ADD COLUMN     "pushWaitingSince" TIMESTAMP(3),
ADD COLUMN     "pushedAt" TIMESTAMP(3),
ADD COLUMN     "whatnotCopyVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "whatnotSyncError" TEXT,
ADD COLUMN     "whatnotSyncPending" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "WnEvergreen" (
    "id" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "kind" "WnEvergreenKind" NOT NULL,
    "whatnotProductId" TEXT NOT NULL,
    "whatnotVariantId" TEXT,
    "title" TEXT,
    "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WnEvergreen_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WnShow" (
    "id" TEXT NOT NULL,
    "whatnotShowId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "visibility" TEXT,
    "scheduledStartAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WnShow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WnShowItem" (
    "id" TEXT NOT NULL,
    "showId" TEXT NOT NULL,
    "itemId" TEXT,
    "evergreenId" TEXT,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WnShowItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WnEvergreen_slot_key" ON "WnEvergreen"("slot");

-- CreateIndex
CREATE UNIQUE INDEX "WnShow_whatnotShowId_key" ON "WnShow"("whatnotShowId");

-- CreateIndex
CREATE INDEX "WnShowItem_itemId_idx" ON "WnShowItem"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "WnShowItem_showId_itemId_key" ON "WnShowItem"("showId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "WnShowItem_showId_evergreenId_key" ON "WnShowItem"("showId", "evergreenId");

-- CreateIndex
CREATE INDEX "WnItem_pushStatus_idx" ON "WnItem"("pushStatus");

-- AddForeignKey
ALTER TABLE "WnShowItem" ADD CONSTRAINT "WnShowItem_showId_fkey" FOREIGN KEY ("showId") REFERENCES "WnShow"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WnShowItem" ADD CONSTRAINT "WnShowItem_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "WnItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WnShowItem" ADD CONSTRAINT "WnShowItem_evergreenId_fkey" FOREIGN KEY ("evergreenId") REFERENCES "WnEvergreen"("id") ON DELETE CASCADE ON UPDATE CASCADE;
