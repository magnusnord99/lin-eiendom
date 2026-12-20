-- Oppgaver som gjøres av et eksternt firma: teller ikke i egne timer.
ALTER TABLE "Oppgave" ADD COLUMN "ekstern" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Oppgave" ADD COLUMN "firma" TEXT;
