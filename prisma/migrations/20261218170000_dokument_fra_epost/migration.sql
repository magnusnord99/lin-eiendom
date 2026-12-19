-- AlterTable
ALTER TABLE "Dokument" ADD COLUMN "epostVedleggId" INTEGER;

-- CreateIndex
CREATE INDEX "Dokument_epostVedleggId_idx" ON "Dokument"("epostVedleggId");
