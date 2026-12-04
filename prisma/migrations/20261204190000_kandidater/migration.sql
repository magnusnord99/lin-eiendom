-- AlterTable
ALTER TABLE "Innstilling" ADD COLUMN "kalkyleRente" REAL NOT NULL DEFAULT 5.5;
ALTER TABLE "Innstilling" ADD COLUMN "kalkyleBelaaningsgrad" REAL NOT NULL DEFAULT 85;
ALTER TABLE "Innstilling" ADD COLUMN "kalkyleLopetidAar" INTEGER NOT NULL DEFAULT 25;
ALTER TABLE "Innstilling" ADD COLUMN "kalkyleSalgskostnadProsent" REAL NOT NULL DEFAULT 2.5;
ALTER TABLE "Innstilling" ADD COLUMN "kalkyleSkattProsent" REAL NOT NULL DEFAULT 22;
ALTER TABLE "Innstilling" ADD COLUMN "kalkyleLedighetProsent" REAL NOT NULL DEFAULT 5;
ALTER TABLE "Innstilling" ADD COLUMN "kalkyleVedlikeholdProsent" REAL NOT NULL DEFAULT 5;
ALTER TABLE "Innstilling" ADD COLUMN "kalkyleLeiePerM2" INTEGER NOT NULL DEFAULT 200;

-- CreateTable
CREATE TABLE "Kandidat" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "kilde" TEXT NOT NULL DEFAULT 'manuell',
    "finnkode" TEXT,
    "hentet" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'ny',
    "notat" TEXT,
    "tittel" TEXT,
    "adresse" TEXT NOT NULL,
    "postnummer" TEXT,
    "poststed" TEXT,
    "lat" REAL,
    "lng" REAL,
    "boligtype" TEXT,
    "eieform" TEXT,
    "braI" INTEGER,
    "bra" INTEGER,
    "tomteareal" INTEGER,
    "rom" INTEGER,
    "soverom" INTEGER,
    "byggeaar" INTEGER,
    "energimerke" TEXT,
    "beskrivelse" TEXT,
    "bilder" TEXT NOT NULL DEFAULT '[]',
    "prisantydning" INTEGER,
    "kjopesum" INTEGER,
    "omkostninger" INTEGER,
    "fellesgjeld" INTEGER,
    "formuesverdi" INTEGER,
    "felleskostMnd" INTEGER,
    "kommunaleAvgAar" INTEGER,
    "eiendomsskattAar" INTEGER,
    "forsikringAar" INTEGER,
    "annetAar" INTEGER,
    "belaaningsgrad" REAL,
    "rente" REAL,
    "laanType" TEXT NOT NULL DEFAULT 'annuitet',
    "lopetidAar" INTEGER,
    "feltkilder" TEXT NOT NULL DEFAULT '{}',
    "opprettetAvId" INTEGER,
    "eiendomId" INTEGER,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "oppdatert" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Scenario" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "kandidatId" INTEGER NOT NULL,
    "navn" TEXT NOT NULL,
    "rekkefolge" INTEGER NOT NULL DEFAULT 0,
    "byggetidMnd" REAL NOT NULL DEFAULT 0,
    "verdiEtter" INTEGER,
    "leieMnd" INTEGER,
    CONSTRAINT "Scenario_kandidatId_fkey" FOREIGN KEY ("kandidatId") REFERENCES "Kandidat" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ScenarioPost" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "scenarioId" INTEGER NOT NULL,
    "pakkeId" INTEGER,
    "navn" TEXT NOT NULL,
    "enhet" TEXT NOT NULL,
    "mengde" REAL NOT NULL,
    "enhetspris" INTEGER NOT NULL,
    CONSTRAINT "ScenarioPost_scenarioId_fkey" FOREIGN KEY ("scenarioId") REFERENCES "Scenario" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ScenarioPost_pakkeId_fkey" FOREIGN KEY ("pakkeId") REFERENCES "Oppussingspakke" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Oppussingspakke" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "navn" TEXT NOT NULL,
    "enhet" TEXT NOT NULL,
    "enhetspris" INTEGER NOT NULL,
    "standardMengde" REAL,
    "mengdeFraAreal" BOOLEAN NOT NULL DEFAULT false,
    "rekkefolge" INTEGER NOT NULL DEFAULT 0,
    "aktiv" BOOLEAN NOT NULL DEFAULT true
);

-- Startsett for priskatalogen (grove anslag; eierne retter dem under Innstillinger).
-- Legges inn her, ikke ved første visning, så to samtidige første lastinger ikke kan lage det to ganger.
INSERT INTO "Oppussingspakke" ("navn", "enhet", "enhetspris", "standardMengde", "mengdeFraAreal", "rekkefolge", "aktiv") VALUES
    ('Kjøkken', 'm2', 15000, 10, false, 0, true),
    ('Bad', 'stk', 250000, 1, false, 1, true),
    ('Gulv', 'm2', 900, NULL, true, 2, true),
    ('Maling', 'm2', 350, NULL, true, 3, true),
    ('Elektrisk', 'm2', 1200, NULL, true, 4, true),
    ('Vinduer', 'stk', 15000, 6, false, 5, true),
    ('Rør', 'fast', 80000, NULL, false, 6, true),
    ('Diverse', 'fast', 50000, NULL, false, 7, true);

-- CreateIndex
CREATE UNIQUE INDEX "Kandidat_finnkode_key" ON "Kandidat"("finnkode");

-- CreateIndex
CREATE UNIQUE INDEX "Kandidat_eiendomId_key" ON "Kandidat"("eiendomId");

-- CreateIndex
CREATE UNIQUE INDEX "ScenarioPost_scenarioId_pakkeId_key" ON "ScenarioPost"("scenarioId", "pakkeId");
