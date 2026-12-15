-- CreateTable
CREATE TABLE "Onske" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "brukerId" INTEGER,
    "tittel" TEXT NOT NULL,
    "beskrivelse" TEXT,
    "type" TEXT NOT NULL DEFAULT 'onske',
    "status" TEXT NOT NULL DEFAULT 'ny',
    "svar" TEXT,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "oppdatert" DATETIME NOT NULL,
    CONSTRAINT "Onske_brukerId_fkey" FOREIGN KEY ("brukerId") REFERENCES "AdminUser" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "OnskeStemme" (
    "onskeId" INTEGER NOT NULL,
    "brukerId" INTEGER NOT NULL,

    PRIMARY KEY ("onskeId", "brukerId"),
    CONSTRAINT "OnskeStemme_onskeId_fkey" FOREIGN KEY ("onskeId") REFERENCES "Onske" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "OnskeStemme_brukerId_fkey" FOREIGN KEY ("brukerId") REFERENCES "AdminUser" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
