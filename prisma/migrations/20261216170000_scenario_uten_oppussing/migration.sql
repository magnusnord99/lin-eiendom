-- AlterTable
-- Rent tillegg, så tabellen ikke bygges på nytt.
ALTER TABLE "Scenario" ADD COLUMN "utenOppussing" BOOLEAN NOT NULL DEFAULT false;
