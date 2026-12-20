-- AlterTable
-- Rene tillegg, så tabellen ikke bygges på nytt.
ALTER TABLE "Timeregistrering" ADD COLUMN "klokketInn" DATETIME;
ALTER TABLE "Timeregistrering" ADD COLUMN "klokketUt" DATETIME;

-- CreateTable
CREATE TABLE "Innstempling" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "brukerId" INTEGER NOT NULL,
    "delprosjektId" INTEGER NOT NULL,
    "startet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Innstempling_brukerId_fkey" FOREIGN KEY ("brukerId") REFERENCES "AdminUser" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Innstempling_delprosjektId_fkey" FOREIGN KEY ("delprosjektId") REFERENCES "Delprosjekt" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Innstempling_brukerId_key" ON "Innstempling"("brukerId");
