-- CreateTable
CREATE TABLE "Logo" (
    "id" INTEGER NOT NULL PRIMARY KEY DEFAULT 1,
    "data" BLOB NOT NULL,
    "mimeType" TEXT NOT NULL,
    "oppdatert" DATETIME NOT NULL
);
