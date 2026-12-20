-- AlterTable
-- Rene tillegg, så tabellen ikke bygges på nytt.
ALTER TABLE "Dokument" ADD COLUMN "mappe" TEXT;
ALTER TABLE "Dokument" ADD COLUMN "rom" TEXT;
ALTER TABLE "Dokument" ADD COLUMN "tema" TEXT;
ALTER TABLE "Dokument" ADD COLUMN "beskrivelse" TEXT;
ALTER TABLE "Dokument" ADD COLUMN "miniatyrPathname" TEXT;

-- CreateIndex
CREATE INDEX "Dokument_eiendomId_kategori_idx" ON "Dokument"("eiendomId", "kategori");
