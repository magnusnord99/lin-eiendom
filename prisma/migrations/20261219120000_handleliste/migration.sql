-- CreateTable
CREATE TABLE "HandlelisteVare" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "dato" TEXT NOT NULL,
    "tekst" TEXT NOT NULL,
    "rekkefolge" INTEGER NOT NULL DEFAULT 0,
    "kjopt" BOOLEAN NOT NULL DEFAULT false,
    "kjoptAvId" INTEGER,
    "kjoptTid" DATETIME,
    "lagtTilAvId" INTEGER,
    "slettet" DATETIME,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "oppdatert" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "HandlelisteVare_dato_rekkefolge_idx" ON "HandlelisteVare"("dato", "rekkefolge");

-- CreateIndex
CREATE INDEX "HandlelisteVare_kjopt_dato_idx" ON "HandlelisteVare"("kjopt", "dato");

