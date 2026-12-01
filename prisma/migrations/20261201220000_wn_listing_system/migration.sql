-- Whatnot listing system, Phase 1 (docs/SPEC.md). Additive only: creates new
-- Wn* tables and touches nothing that already exists. The data wipe is NOT
-- part of this migration (it runs from `npm run wn:wipe`, with a confirmation,
-- after a database snapshot) so a deploy can never delete data by itself.

-- CreateEnum
CREATE TYPE "WnBatchStatus" AS ENUM ('OPEN', 'FINALIZED', 'PUSHED');

-- CreateEnum
CREATE TYPE "WnItemStatus" AS ENUM ('DRAFT', 'APPROVED', 'FINALIZED', 'PUSHED', 'LISTED', 'UNSOLD', 'SOLD', 'RETURNED', 'DELETED');

-- CreateEnum
CREATE TYPE "WnPhotoKind" AS ENUM ('COVER', 'SIZE_TAG', 'MATERIAL_TAG', 'DETAIL', 'SEPARATOR');

-- CreateEnum
CREATE TYPE "WnAiStatus" AS ENUM ('PENDING', 'RUNNING', 'DONE', 'FAILED');

-- CreateTable
CREATE TABLE "WnSetting" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "costPerItem" DECIMAL(10,2) NOT NULL DEFAULT 4.50,
    "nextBarcodeSeq" INTEGER NOT NULL DEFAULT 1,
    "reducedProfileId" TEXT,
    "titleMaxLength" INTEGER NOT NULL DEFAULT 140,
    "aiModel" TEXT NOT NULL DEFAULT 'claude-haiku-5-5',
    "brandUppercase" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WnSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WnSeries" (
    "code" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "rangeStart" INTEGER NOT NULL,
    "rangeEnd" INTEGER NOT NULL,
    "defaultNwt" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "WnSeries_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "WnItemType" (
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "suggestedPrice" INTEGER,
    "measurementFields" TEXT[],
    "measurementsOptional" BOOLEAN NOT NULL DEFAULT false,
    "noXCode" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "WnItemType_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "WnBatch" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "status" "WnBatchStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finalizedAt" TIMESTAMP(3),

    CONSTRAINT "WnBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WnItem" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "stackPosition" INTEGER NOT NULL,
    "barcodeId" TEXT,
    "seriesCode" INTEGER,
    "typeKey" TEXT,
    "numberValue" INTEGER,
    "numberSuffix" TEXT NOT NULL DEFAULT '',
    "displayNumber" TEXT,
    "status" "WnItemStatus" NOT NULL DEFAULT 'DRAFT',
    "brand" TEXT,
    "sizeRaw" TEXT,
    "sizeDisplay" TEXT,
    "material" TEXT,
    "color" TEXT,
    "descPhrase" TEXT,
    "flaws" TEXT,
    "noFlaws" BOOLEAN NOT NULL DEFAULT false,
    "condition" TEXT,
    "subCategory" TEXT,
    "isNwt" BOOLEAN NOT NULL DEFAULT false,
    "accessoryKind" TEXT,
    "vintageKind" TEXT,
    "price" INTEGER,
    "cost" DECIMAL(10,2) NOT NULL DEFAULT 4.50,
    "ptp" DECIMAL(5,1),
    "waist" DECIMAL(5,1),
    "hips" DECIMAL(5,1),
    "length" DECIMAL(5,1),
    "ringSize" TEXT,
    "title" TEXT,
    "description" TEXT,
    "whatnotProductId" TEXT,
    "whatnotVariantId" TEXT,
    "runCount" INTEGER NOT NULL DEFAULT 0,
    "soldAt" TIMESTAMP(3),
    "soldPrice" DECIMAL(10,2),
    "aiStatus" "WnAiStatus" NOT NULL DEFAULT 'PENDING',
    "aiJson" JSONB,
    "aiError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WnItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WnVoidedBarcode" (
    "barcodeId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "voidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WnVoidedBarcode_pkey" PRIMARY KEY ("barcodeId")
);

-- CreateTable
CREATE TABLE "WnPhoto" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "itemId" TEXT,
    "clientKey" TEXT NOT NULL,
    "fileName" TEXT,
    "b2Key" TEXT NOT NULL,
    "kind" "WnPhotoKind" NOT NULL DEFAULT 'DETAIL',
    "capturedAt" TIMESTAMP(3),
    "fileModifiedAt" TIMESTAMP(3),
    "position" INTEGER NOT NULL,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" TIMESTAMP(3),
    "width" INTEGER,
    "height" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WnPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WnItem_barcodeId_key" ON "WnItem"("barcodeId");

-- CreateIndex
CREATE INDEX "WnItem_batchId_idx" ON "WnItem"("batchId");

-- CreateIndex
CREATE INDEX "WnItem_status_idx" ON "WnItem"("status");

-- CreateIndex
CREATE INDEX "WnItem_seriesCode_numberValue_numberSuffix_idx" ON "WnItem"("seriesCode", "numberValue", "numberSuffix");

-- CreateIndex
CREATE UNIQUE INDEX "WnItem_batchId_stackPosition_key" ON "WnItem"("batchId", "stackPosition");

-- CreateIndex
CREATE INDEX "WnPhoto_batchId_position_idx" ON "WnPhoto"("batchId", "position");

-- CreateIndex
CREATE INDEX "WnPhoto_itemId_idx" ON "WnPhoto"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "WnPhoto_batchId_clientKey_key" ON "WnPhoto"("batchId", "clientKey");

-- AddForeignKey
ALTER TABLE "WnItem" ADD CONSTRAINT "WnItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "WnBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WnItem" ADD CONSTRAINT "WnItem_seriesCode_fkey" FOREIGN KEY ("seriesCode") REFERENCES "WnSeries"("code") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WnItem" ADD CONSTRAINT "WnItem_typeKey_fkey" FOREIGN KEY ("typeKey") REFERENCES "WnItemType"("key") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WnPhoto" ADD CONSTRAINT "WnPhoto_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "WnBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WnPhoto" ADD CONSTRAINT "WnPhoto_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "WnItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Duplicate live numbers must be impossible (spec "Data model", Constraint).
-- A number belongs only to an item that has not sold or been deleted.
-- Prisma cannot express a partial unique index, so it lives here.
CREATE UNIQUE INDEX "WnItem_live_number_key"
  ON "WnItem" ("seriesCode", "numberValue", "numberSuffix")
  WHERE "numberValue" IS NOT NULL AND "status" NOT IN ('SOLD', 'DELETED');
