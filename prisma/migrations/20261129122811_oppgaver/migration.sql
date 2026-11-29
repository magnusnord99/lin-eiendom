-- CreateTable
CREATE TABLE "Oppgave" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "eiendomId" INTEGER NOT NULL,
    "delprosjektId" INTEGER,
    "tittel" TEXT NOT NULL,
    "beskrivelse" TEXT,
    "estimerteTimer" REAL,
    "estimertKostnad" INTEGER,
    "frist" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'apen',
    "ferdigDato" DATETIME,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "oppdatert" DATETIME NOT NULL,
    CONSTRAINT "Oppgave_eiendomId_fkey" FOREIGN KEY ("eiendomId") REFERENCES "Bolig" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Oppgave_delprosjektId_fkey" FOREIGN KEY ("delprosjektId") REFERENCES "Delprosjekt" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "OppgaveAnsvarlig" (
    "oppgaveId" INTEGER NOT NULL,
    "brukerId" INTEGER NOT NULL,

    PRIMARY KEY ("oppgaveId", "brukerId"),
    CONSTRAINT "OppgaveAnsvarlig_oppgaveId_fkey" FOREIGN KEY ("oppgaveId") REFERENCES "Oppgave" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "OppgaveAnsvarlig_brukerId_fkey" FOREIGN KEY ("brukerId") REFERENCES "AdminUser" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
