-- AlterTable
ALTER TABLE "Okonomipost" ADD COLUMN "fraDato" DATETIME;
ALTER TABLE "Okonomipost" ADD COLUMN "tilDato" DATETIME;
ALTER TABLE "Okonomipost" ADD COLUMN "sikkerhet" TEXT NOT NULL DEFAULT 'avtalt';
ALTER TABLE "Okonomipost" ADD COLUMN "notat" TEXT;
