-- AlterTable
ALTER TABLE "HandlelisteVare" ADD COLUMN "butikkId" INTEGER;
ALTER TABLE "HandlelisteVare" ADD COLUMN "listeId" INTEGER;

-- CreateTable
CREATE TABLE "HandlelisteListe" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "dato" TEXT NOT NULL,
    "navn" TEXT NOT NULL,
    "rekkefolge" INTEGER NOT NULL DEFAULT 0,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "HandlelisteButikk" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "navn" TEXT NOT NULL,
    "nokkel" TEXT NOT NULL,
    "sistBrukt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "HandlelisteListe_dato_rekkefolge_idx" ON "HandlelisteListe"("dato", "rekkefolge");

-- CreateIndex
CREATE UNIQUE INDEX "HandlelisteButikk_nokkel_key" ON "HandlelisteButikk"("nokkel");

-- CreateIndex
CREATE INDEX "HandlelisteVare_listeId_idx" ON "HandlelisteVare"("listeId");

-- CreateIndex
CREATE INDEX "HandlelisteVare_butikkId_idx" ON "HandlelisteVare"("butikkId");

-- Varene som finnes, legges i «Handletur 1» på sin dag. Ingenting slettes.
INSERT INTO "HandlelisteListe" ("dato", "navn", "rekkefolge")
SELECT DISTINCT "dato", 'Handletur 1', 0 FROM "HandlelisteVare";

UPDATE "HandlelisteVare"
SET "listeId" = (SELECT "id" FROM "HandlelisteListe" WHERE "HandlelisteListe"."dato" = "HandlelisteVare"."dato")
WHERE "listeId" IS NULL;
