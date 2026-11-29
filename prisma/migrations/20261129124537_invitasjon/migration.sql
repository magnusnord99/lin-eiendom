-- CreateTable
CREATE TABLE "Invitasjon" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "brukerId" INTEGER NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "utloper" DATETIME NOT NULL,
    "bruktTidspunkt" DATETIME,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Invitasjon_brukerId_fkey" FOREIGN KEY ("brukerId") REFERENCES "AdminUser" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Invitasjon_tokenHash_key" ON "Invitasjon"("tokenHash");
