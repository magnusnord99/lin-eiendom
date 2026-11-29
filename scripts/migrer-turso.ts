// Kjører Prisma-migrasjonene mot en libsql/Turso-database. Prisma CLI kan ikke
// selv koble til en Turso-URL (`prisma migrate deploy` krever file:), så dette
// skriptet gjør samme jobb: kjører migrasjonene i prisma/migrations i rekkefølge
// og fører dem i `_prisma_migrations` på samme format som Prisma.
//
//   npx tsx scripts/migrer-turso.ts                      # viser hva som mangler, skriver ingenting
//   npx tsx scripts/migrer-turso.ts --utfor              # kjører manglende migrasjoner
//   npx tsx scripts/migrer-turso.ts --utfor --baseline 20260405171307_init
//       # markerer en migrasjon som allerede kjørt uten å kjøre den (databasen
//       # ble opprinnelig opprettet uten migrasjonshistorikk)
//
// Leser DATABASE_URL og TURSO_AUTH_TOKEN fra miljøet. Stopper på første feil.
import "dotenv/config";
import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";

const MIGRASJONSMAPPE = path.join(process.cwd(), "prisma", "migrations");

async function main() {
  const args = process.argv.slice(2);
  const utfor = args.includes("--utfor");
  const baseline = new Set(args.flatMap((arg, i) => (arg === "--baseline" && args[i + 1] ? [args[i + 1]] : [])));

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL er ikke satt.");
  const db = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
  console.log(`Database: ${url.startsWith("file:") ? url : new URL(url).host}`);

  const migrasjoner = readdirSync(MIGRASJONSMAPPE)
    .filter((navn) => statSync(path.join(MIGRASJONSMAPPE, navn)).isDirectory())
    .sort();
  for (const navn of baseline) {
    if (!migrasjoner.includes(navn)) throw new Error(`Ukjent migrasjon i --baseline: ${navn}`);
  }

  const harTabell = await db.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '_prisma_migrations'");
  const kjort = new Set<string>();
  if (harTabell.rows.length > 0) {
    const rader = await db.execute("SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL");
    for (const rad of rader.rows) kjort.add(String(rad.migration_name));
  }

  const mangler = migrasjoner.filter((navn) => !kjort.has(navn));
  if (mangler.length === 0) {
    console.log("Alle migrasjoner er allerede kjørt.");
    return;
  }

  console.log(`${kjort.size} kjørt fra før, ${mangler.length} mangler:`);
  for (const navn of mangler) console.log(`  ${baseline.has(navn) ? "[markeres som kjørt]" : "[kjøres]           "} ${navn}`);

  if (!utfor) {
    console.log("\nTørrkjøring: ingenting er endret. Legg til --utfor for å kjøre.");
    return;
  }

  if (harTabell.rows.length === 0) {
    await db.execute(`CREATE TABLE "_prisma_migrations" (
      "id" TEXT PRIMARY KEY NOT NULL,
      "checksum" TEXT NOT NULL,
      "finished_at" DATETIME,
      "migration_name" TEXT NOT NULL,
      "logs" TEXT,
      "rolled_back_at" DATETIME,
      "started_at" DATETIME NOT NULL DEFAULT current_timestamp,
      "applied_steps_count" INTEGER UNSIGNED NOT NULL DEFAULT 0
    )`);
  }

  for (const navn of mangler) {
    const sql = readFileSync(path.join(MIGRASJONSMAPPE, navn, "migration.sql"), "utf-8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    const startet = Date.now();

    if (!baseline.has(navn)) {
      try {
        await db.executeMultiple(sql);
      } catch (error) {
        console.error(`\nFEIL i ${navn}: ${error instanceof Error ? error.message : error}`);
        console.error("Stoppet. Senere migrasjoner er ikke kjørt. Sjekk databasen før du prøver igjen.");
        process.exit(1);
      }
    }

    await db.execute({
      sql: `INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "started_at", "applied_steps_count") VALUES (?, ?, ?, ?, ?, ?)`,
      args: [randomUUID(), checksum, Date.now(), navn, startet, baseline.has(navn) ? 0 : 1],
    });
    console.log(`  ok  ${navn}${baseline.has(navn) ? " (markert som kjørt)" : ""}`);
  }

  console.log("\nFerdig.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
