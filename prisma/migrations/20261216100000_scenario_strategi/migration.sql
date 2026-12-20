-- AlterTable
ALTER TABLE "Innstilling" ADD COLUMN "disponibeltBelop" INTEGER;

-- AlterTable
ALTER TABLE "Kandidat" ADD COLUMN "planlagtKjop" DATETIME;

-- AlterTable
ALTER TABLE "Oppussingspakke" ADD COLUMN "standardUker" REAL;

-- AlterTable
ALTER TABLE "ScenarioPost" ADD COLUMN "uker" REAL;

-- AlterTable
-- Skrevet for hånd som rene tillegg, så tabellen ikke bygges på nytt.
ALTER TABLE "Scenario" ADD COLUMN "strategi" TEXT NOT NULL DEFAULT 'leie';
ALTER TABLE "Scenario" ADD COLUMN "byggetidAuto" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Scenario" ADD COLUMN "leieUnderOppussingMnd" INTEGER;
ALTER TABLE "Scenario" ADD COLUMN "salgstidMnd" REAL NOT NULL DEFAULT 2;

-- Scenarier som alt har en byggetid, beholder den som overstyring.
UPDATE "Scenario" SET "byggetidAuto" = false WHERE "byggetidMnd" > 0;

-- Standardtider for startsettet. Pakker som har fått nytt navn, står uten tid til den settes.
UPDATE "Oppussingspakke" SET "standardUker" = 3 WHERE "navn" = 'Kjøkken';
UPDATE "Oppussingspakke" SET "standardUker" = 4 WHERE "navn" = 'Bad';
UPDATE "Oppussingspakke" SET "standardUker" = 2 WHERE "navn" = 'Gulv';
UPDATE "Oppussingspakke" SET "standardUker" = 2 WHERE "navn" = 'Maling';
UPDATE "Oppussingspakke" SET "standardUker" = 3 WHERE "navn" = 'Elektrisk';
UPDATE "Oppussingspakke" SET "standardUker" = 1 WHERE "navn" = 'Vinduer';
UPDATE "Oppussingspakke" SET "standardUker" = 2 WHERE "navn" = 'Rør';
UPDATE "Oppussingspakke" SET "standardUker" = 1 WHERE "navn" = 'Diverse';

-- Poster som alt er krysset av, får pakkens standardtid.
UPDATE "ScenarioPost" SET "uker" = (SELECT "standardUker" FROM "Oppussingspakke" WHERE "Oppussingspakke"."id" = "ScenarioPost"."pakkeId")
WHERE "pakkeId" IS NOT NULL;
