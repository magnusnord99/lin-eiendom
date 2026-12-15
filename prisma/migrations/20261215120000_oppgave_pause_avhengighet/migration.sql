-- AlterTable
ALTER TABLE "Oppgave" ADD COLUMN "pauset" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Oppgave" ADD COLUMN "pauseTil" DATETIME;

-- CreateTable
CREATE TABLE "OppgaveAvhengighet" (
    "oppgaveId" INTEGER NOT NULL,
    "avhengerAvId" INTEGER NOT NULL,

    PRIMARY KEY ("oppgaveId", "avhengerAvId"),
    CONSTRAINT "OppgaveAvhengighet_oppgaveId_fkey" FOREIGN KEY ("oppgaveId") REFERENCES "Oppgave" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "OppgaveAvhengighet_avhengerAvId_fkey" FOREIGN KEY ("avhengerAvId") REFERENCES "Oppgave" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "OppgaveAvhengighet_avhengerAvId_idx" ON "OppgaveAvhengighet"("avhengerAvId");
