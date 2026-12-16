-- CreateTable
CREATE TABLE "Samtale" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "type" TEXT NOT NULL,
    "eiendomId" INTEGER,
    "oppgaveId" INTEGER,
    "direkteNokkel" TEXT,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sisteMeldingId" INTEGER NOT NULL DEFAULT 0,
    "sistAktivitet" DATETIME,
    CONSTRAINT "Samtale_eiendomId_fkey" FOREIGN KEY ("eiendomId") REFERENCES "Bolig" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Samtale_oppgaveId_fkey" FOREIGN KEY ("oppgaveId") REFERENCES "Oppgave" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SamtaleDeltaker" (
    "samtaleId" INTEGER NOT NULL,
    "brukerId" INTEGER NOT NULL,
    "sistLestMeldingId" INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY ("samtaleId", "brukerId"),
    CONSTRAINT "SamtaleDeltaker_samtaleId_fkey" FOREIGN KEY ("samtaleId") REFERENCES "Samtale" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SamtaleDeltaker_brukerId_fkey" FOREIGN KEY ("brukerId") REFERENCES "AdminUser" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Melding" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "samtaleId" INTEGER NOT NULL,
    "avsenderId" INTEGER,
    "tekst" TEXT NOT NULL,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Melding_samtaleId_fkey" FOREIGN KEY ("samtaleId") REFERENCES "Samtale" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Melding_avsenderId_fkey" FOREIGN KEY ("avsenderId") REFERENCES "AdminUser" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Samtale_eiendomId_key" ON "Samtale"("eiendomId");

-- CreateIndex
CREATE UNIQUE INDEX "Samtale_oppgaveId_key" ON "Samtale"("oppgaveId");

-- CreateIndex
CREATE UNIQUE INDEX "Samtale_direkteNokkel_key" ON "Samtale"("direkteNokkel");

-- CreateIndex
CREATE INDEX "Samtale_type_sistAktivitet_idx" ON "Samtale"("type", "sistAktivitet");

-- CreateIndex
CREATE INDEX "SamtaleDeltaker_brukerId_idx" ON "SamtaleDeltaker"("brukerId");

-- CreateIndex
CREATE INDEX "Melding_samtaleId_id_idx" ON "Melding"("samtaleId", "id");
