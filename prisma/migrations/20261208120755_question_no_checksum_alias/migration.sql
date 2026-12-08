-- AlterTable
ALTER TABLE "ErrorItem" ADD COLUMN "legacySource" TEXT;

-- CreateIndex
CREATE INDEX "ErrorItem_legacySource_idx" ON "ErrorItem"("legacySource");
