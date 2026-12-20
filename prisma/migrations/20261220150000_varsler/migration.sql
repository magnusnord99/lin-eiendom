-- CreateTable
CREATE TABLE "Varsel" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "brukerId" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "tittel" TEXT NOT NULL,
    "tekst" TEXT,
    "lenke" TEXT,
    "lest" BOOLEAN NOT NULL DEFAULT false,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Varsel_brukerId_fkey" FOREIGN KEY ("brukerId") REFERENCES "AdminUser" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Varsel_brukerId_lest_id_idx" ON "Varsel"("brukerId", "lest", "id");
