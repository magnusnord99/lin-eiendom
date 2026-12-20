-- CreateTable
CREATE TABLE "Dokumentmappe" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "eiendomId" INTEGER NOT NULL,
    "sti" TEXT NOT NULL,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Dokumentmappe_eiendomId_fkey" FOREIGN KEY ("eiendomId") REFERENCES "Bolig" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Dokumentmappe_eiendomId_sti_key" ON "Dokumentmappe"("eiendomId", "sti");

-- Mappene som finnes i dag, med alle overmappene sine. Ingen dokumenter endres.
WITH RECURSIVE deler("eiendomId", "sti", "rest") AS (
    SELECT DISTINCT "eiendomId", '', "mappe" || '/' FROM "Dokument" WHERE "mappe" IS NOT NULL AND "mappe" <> ''
    UNION
    SELECT "eiendomId",
           CASE WHEN "sti" = '' THEN '' ELSE "sti" || '/' END || substr("rest", 1, instr("rest", '/') - 1),
           substr("rest", instr("rest", '/') + 1)
    FROM deler WHERE "rest" <> ''
)
INSERT OR IGNORE INTO "Dokumentmappe" ("eiendomId", "sti")
SELECT DISTINCT "eiendomId", "sti" FROM deler WHERE "sti" <> '';
