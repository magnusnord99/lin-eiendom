-- CreateTable
CREATE TABLE "PlanlagtArbeid" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "dato" DATETIME NOT NULL,
    "oppgaveId" INTEGER NOT NULL,
    "brukerId" INTEGER NOT NULL,
    "gjorFerdig" BOOLEAN NOT NULL DEFAULT true,
    "timer" REAL,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlanlagtArbeid_oppgaveId_fkey" FOREIGN KEY ("oppgaveId") REFERENCES "Oppgave" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PlanlagtArbeid_brukerId_fkey" FOREIGN KEY ("brukerId") REFERENCES "AdminUser" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "PlanlagtArbeid_dato_idx" ON "PlanlagtArbeid"("dato");

-- CreateIndex
CREATE UNIQUE INDEX "PlanlagtArbeid_dato_oppgaveId_brukerId_key" ON "PlanlagtArbeid"("dato", "oppgaveId", "brukerId");
