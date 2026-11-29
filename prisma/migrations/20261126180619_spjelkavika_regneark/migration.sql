-- Regneark-paritet for Spjelkavika:
--  * Bolig: budsjettramme, estimerte timer og prosjektperiode (oversikt/burn-up)
--  * Budsjettpost: detaljert budsjett (pris x antall) per delprosjekt
--  * Tabell: frie lister/tabeller per eiendom
--  * Kapitalinnskudd.brukerId kan være NULL (innskudd som ikke kommer fra en eier, f.eks. lån)
--  * Utgift.belop INTEGER -> REAL (kroner med øre). Eksisterende heltall beholdes uendret.
-- Fremmednøklene beholder ON DELETE RESTRICT, som i de opprinnelige migrasjonene.
-- AlterTable
ALTER TABLE "Bolig" ADD COLUMN "budsjettRamme" INTEGER;
ALTER TABLE "Bolig" ADD COLUMN "estimerteTimer" INTEGER;
ALTER TABLE "Bolig" ADD COLUMN "planlagtFerdig" DATETIME;
ALTER TABLE "Bolig" ADD COLUMN "prosjektStart" DATETIME;

-- CreateTable
CREATE TABLE "Budsjettpost" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "delprosjektId" INTEGER NOT NULL,
    "kategori" TEXT NOT NULL,
    "beskrivelse" TEXT NOT NULL,
    "pris" REAL NOT NULL,
    "antall" REAL NOT NULL DEFAULT 1,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "oppdatert" DATETIME NOT NULL,
    CONSTRAINT "Budsjettpost_delprosjektId_fkey" FOREIGN KEY ("delprosjektId") REFERENCES "Delprosjekt" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Tabell" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "eiendomId" INTEGER NOT NULL,
    "navn" TEXT NOT NULL,
    "kolonner" TEXT NOT NULL DEFAULT '[]',
    "rader" TEXT NOT NULL DEFAULT '[]',
    "avkrysning" BOOLEAN NOT NULL DEFAULT false,
    "versjon" INTEGER NOT NULL DEFAULT 1,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "oppdatert" DATETIME NOT NULL,
    CONSTRAINT "Tabell_eiendomId_fkey" FOREIGN KEY ("eiendomId") REFERENCES "Bolig" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Kapitalinnskudd" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "eiendomId" INTEGER NOT NULL,
    "brukerId" INTEGER,
    "dato" DATETIME NOT NULL,
    "belop" INTEGER NOT NULL,
    "beskrivelse" TEXT,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Kapitalinnskudd_eiendomId_fkey" FOREIGN KEY ("eiendomId") REFERENCES "Bolig" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Kapitalinnskudd_brukerId_fkey" FOREIGN KEY ("brukerId") REFERENCES "AdminUser" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Kapitalinnskudd" ("belop", "beskrivelse", "brukerId", "dato", "eiendomId", "id", "opprettet") SELECT "belop", "beskrivelse", "brukerId", "dato", "eiendomId", "id", "opprettet" FROM "Kapitalinnskudd";
DROP TABLE "Kapitalinnskudd";
ALTER TABLE "new_Kapitalinnskudd" RENAME TO "Kapitalinnskudd";
CREATE TABLE "new_Utgift" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "eiendomId" INTEGER NOT NULL,
    "delprosjektId" INTEGER,
    "dato" DATETIME NOT NULL,
    "kategori" TEXT NOT NULL,
    "beskrivelse" TEXT,
    "leverandor" TEXT,
    "belop" REAL NOT NULL,
    "betaltAvBrukerId" INTEGER,
    "kvitteringBilde" BLOB,
    "kvitteringMimeType" TEXT,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Utgift_eiendomId_fkey" FOREIGN KEY ("eiendomId") REFERENCES "Bolig" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Utgift_delprosjektId_fkey" FOREIGN KEY ("delprosjektId") REFERENCES "Delprosjekt" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Utgift_betaltAvBrukerId_fkey" FOREIGN KEY ("betaltAvBrukerId") REFERENCES "AdminUser" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Utgift" ("belop", "beskrivelse", "betaltAvBrukerId", "dato", "delprosjektId", "eiendomId", "id", "kategori", "kvitteringBilde", "kvitteringMimeType", "leverandor", "opprettet") SELECT "belop", "beskrivelse", "betaltAvBrukerId", "dato", "delprosjektId", "eiendomId", "id", "kategori", "kvitteringBilde", "kvitteringMimeType", "leverandor", "opprettet" FROM "Utgift";
DROP TABLE "Utgift";
ALTER TABLE "new_Utgift" RENAME TO "Utgift";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
