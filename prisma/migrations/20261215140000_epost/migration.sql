-- CreateTable
CREATE TABLE "Postkasse" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "adresse" TEXT NOT NULL,
    "navn" TEXT NOT NULL,
    "brukerId" INTEGER,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Postkasse_brukerId_fkey" FOREIGN KEY ("brukerId") REFERENCES "AdminUser" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "EpostTrad" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "postkasseId" INTEGER NOT NULL,
    "emne" TEXT NOT NULL,
    "mappe" TEXT NOT NULL DEFAULT 'innboks',
    "ulest" BOOLEAN NOT NULL DEFAULT true,
    "sistAktivitet" DATETIME NOT NULL,
    "sisteFra" TEXT NOT NULL,
    "utdrag" TEXT NOT NULL DEFAULT '',
    "antall" INTEGER NOT NULL DEFAULT 0,
    "harVedlegg" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "EpostTrad_postkasseId_fkey" FOREIGN KEY ("postkasseId") REFERENCES "Postkasse" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Epost" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "tradId" INTEGER NOT NULL,
    "postkasseId" INTEGER NOT NULL,
    "retning" TEXT NOT NULL DEFAULT 'inn',
    "resendId" TEXT,
    "messageId" TEXT,
    "inReplyTo" TEXT,
    "referanser" TEXT,
    "fraAdresse" TEXT NOT NULL,
    "fraNavn" TEXT,
    "til" TEXT NOT NULL DEFAULT '[]',
    "kopi" TEXT NOT NULL DEFAULT '[]',
    "svarTil" TEXT,
    "emne" TEXT NOT NULL,
    "tekst" TEXT,
    "html" TEXT,
    "autentisering" TEXT,
    "tidspunkt" DATETIME NOT NULL,
    CONSTRAINT "Epost_tradId_fkey" FOREIGN KEY ("tradId") REFERENCES "EpostTrad" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Epost_postkasseId_fkey" FOREIGN KEY ("postkasseId") REFERENCES "Postkasse" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "EpostVedlegg" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "epostId" INTEGER NOT NULL,
    "filnavn" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "storrelse" INTEGER NOT NULL,
    "blobPathname" TEXT,
    "resendVedleggId" TEXT,
    "contentId" TEXT,
    "innebygd" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "EpostVedlegg_epostId_fkey" FOREIGN KEY ("epostId") REFERENCES "Epost" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Postkasse_adresse_key" ON "Postkasse"("adresse");

-- CreateIndex
CREATE UNIQUE INDEX "Postkasse_brukerId_key" ON "Postkasse"("brukerId");

-- CreateIndex
CREATE INDEX "EpostTrad_postkasseId_mappe_sistAktivitet_idx" ON "EpostTrad"("postkasseId", "mappe", "sistAktivitet");

-- CreateIndex
CREATE INDEX "Epost_postkasseId_messageId_idx" ON "Epost"("postkasseId", "messageId");

-- CreateIndex
CREATE INDEX "Epost_tradId_tidspunkt_idx" ON "Epost"("tradId", "tidspunkt");

-- CreateIndex
CREATE UNIQUE INDEX "Epost_postkasseId_resendId_key" ON "Epost"("postkasseId", "resendId");

-- CreateIndex
CREATE INDEX "EpostVedlegg_epostId_idx" ON "EpostVedlegg"("epostId");

