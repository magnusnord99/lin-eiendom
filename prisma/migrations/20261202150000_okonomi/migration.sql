-- CreateTable
CREATE TABLE "Laan" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "eiendomId" INTEGER NOT NULL,
    "navn" TEXT NOT NULL,
    "belop" INTEGER NOT NULL,
    "rente" REAL NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'annuitet',
    "lopetidAar" INTEGER NOT NULL,
    "startDato" DATETIME NOT NULL,
    "termingebyr" INTEGER NOT NULL DEFAULT 0,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "oppdatert" DATETIME NOT NULL,
    CONSTRAINT "Laan_eiendomId_fkey" FOREIGN KEY ("eiendomId") REFERENCES "Bolig" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Okonomipost" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "eiendomId" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "navn" TEXT NOT NULL,
    "belop" INTEGER NOT NULL,
    "per" TEXT NOT NULL DEFAULT 'maned',
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "oppdatert" DATETIME NOT NULL,
    CONSTRAINT "Okonomipost_eiendomId_fkey" FOREIGN KEY ("eiendomId") REFERENCES "Bolig" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
