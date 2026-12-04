-- AlterTable
ALTER TABLE "Innstilling" ADD COLUMN "prisvekstProsent" REAL NOT NULL DEFAULT 3;
ALTER TABLE "Innstilling" ADD COLUMN "leievekstProsent" REAL NOT NULL DEFAULT 3;
ALTER TABLE "Innstilling" ADD COLUMN "kostnadsvekstProsent" REAL NOT NULL DEFAULT 3;
ALTER TABLE "Innstilling" ADD COLUMN "renteendringProsentpoeng" REAL NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Bolig" ADD COLUMN "prisvekstProsent" REAL;
ALTER TABLE "Bolig" ADD COLUMN "leievekstProsent" REAL;
ALTER TABLE "Bolig" ADD COLUMN "kostnadsvekstProsent" REAL;
ALTER TABLE "Bolig" ADD COLUMN "planlagtSalgDato" DATETIME;
ALTER TABLE "Bolig" ADD COLUMN "planlagtSalgssum" INTEGER;
