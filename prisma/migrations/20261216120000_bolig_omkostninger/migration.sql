-- AlterTable
-- Skrevet for hånd som rene tillegg, så tabellen ikke bygges på nytt.
ALTER TABLE "Bolig" ADD COLUMN "kjopsomkostninger" INTEGER;
ALTER TABLE "Bolig" ADD COLUMN "salgskostnad" INTEGER;
ALTER TABLE "Bolig" ADD COLUMN "salgsdato" DATETIME;
