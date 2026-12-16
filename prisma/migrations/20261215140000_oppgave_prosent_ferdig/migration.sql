-- Hvor mange prosent av oppgaven som er gjort (0-100).
ALTER TABLE "Oppgave" ADD COLUMN "prosentFerdig" INTEGER NOT NULL DEFAULT 0;
