-- CreateTable
CREATE TABLE "ApiNokkel" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "brukerId" INTEGER NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'pat',
    "navn" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "utloper" DATETIME,
    "refreshHash" TEXT,
    "refreshUtloper" DATETIME,
    "oauthKlientId" TEXT,
    "sistBrukt" DATETIME,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ApiNokkel_brukerId_fkey" FOREIGN KEY ("brukerId") REFERENCES "AdminUser" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "OAuthKlient" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "klientId" TEXT NOT NULL,
    "navn" TEXT NOT NULL,
    "redirectUris" TEXT NOT NULL,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "OAuthKode" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "kodeHash" TEXT NOT NULL,
    "klientId" TEXT NOT NULL,
    "brukerId" INTEGER NOT NULL,
    "redirectUri" TEXT NOT NULL,
    "codeChallenge" TEXT NOT NULL,
    "utloper" DATETIME NOT NULL,
    "brukt" DATETIME,
    "opprettet" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OAuthKode_brukerId_fkey" FOREIGN KEY ("brukerId") REFERENCES "AdminUser" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ApiNokkel_tokenHash_key" ON "ApiNokkel"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "ApiNokkel_refreshHash_key" ON "ApiNokkel"("refreshHash");

-- CreateIndex
CREATE UNIQUE INDEX "OAuthKlient_klientId_key" ON "OAuthKlient"("klientId");

-- CreateIndex
CREATE UNIQUE INDEX "OAuthKode_kodeHash_key" ON "OAuthKode"("kodeHash");
