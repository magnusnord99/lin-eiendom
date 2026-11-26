// Importerer et regneark-uttrekk (se scripts/regneark-til-json.py) til databasen
// som DATABASE_URL (+ TURSO_AUTH_TOKEN) peker på.
//
//   npx tsx scripts/importer-regneark.ts uttrekk.json                 # tørrkjøring: validerer og viser avstemming
//   npx tsx scripts/importer-regneark.ts uttrekk.json --utfor         # oppretter eiendommen og skriver alt
//   npx tsx scripts/importer-regneark.ts uttrekk.json --utfor --eiendom-id 7   # fyller en eksisterende, tom eiendom
//
// Uten --utfor skrives ingenting. Selve skrivingen skjer i én transaksjon.
import "dotenv/config";
import { readFileSync } from "node:fs";
import { PrismaClient } from "@/app/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { validerRegnearkImport, kjorRegnearkImport } from "@/lib/import/regneark";

const kr = (verdi: number) =>
  new Intl.NumberFormat("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(verdi);

async function main() {
  const args = process.argv.slice(2);
  const filsti = args.find((arg) => !arg.startsWith("--"));
  const utfor = args.includes("--utfor");
  const eiendomIdIndeks = args.indexOf("--eiendom-id");
  const eiendomId = eiendomIdIndeks >= 0 ? Number(args[eiendomIdIndeks + 1]) : undefined;

  if (!filsti || (eiendomId !== undefined && !Number.isInteger(eiendomId))) {
    console.error("Bruk: npx tsx scripts/importer-regneark.ts <uttrekk.json> [--utfor] [--eiendom-id <id>]");
    process.exit(2);
  }

  const dbUrl = process.env.DATABASE_URL ?? "file:./dev.db";
  const adapter = new PrismaLibSql({ url: dbUrl, authToken: process.env.TURSO_AUTH_TOKEN });
  const prisma = new PrismaClient({ adapter });

  try {
    const eiere = await prisma.adminUser.findMany({ where: { rolle: "eier" }, select: { navn: true } });
    if (eiere.length === 0) {
      console.error("Fant ingen eiere i databasen. Kjør `npx prisma db seed` først.");
      process.exit(1);
    }

    const uttrekk: unknown = JSON.parse(readFileSync(filsti, "utf-8"));
    const resultat = validerRegnearkImport(uttrekk, eiere.map((eier) => eier.navn));

    if (!resultat.ok) {
      console.error(`Uttrekket har ${resultat.feil.length} feil og ble ikke importert:`);
      for (const feil of resultat.feil) console.error(`  - ${feil}`);
      process.exit(1);
    }

    const { plan } = resultat;
    const a = plan.avstemming;
    console.log(`Database: ${dbUrl.startsWith("file:") ? dbUrl : new URL(dbUrl).host}`);
    console.log(`Eiendom: ${plan.data.eiendom.tittel}${eiendomId !== undefined ? ` (fylles inn i eiendom #${eiendomId})` : " (opprettes)"}`);
    console.log(`Delprosjekter (${plan.delprosjekter.length}): ${plan.delprosjekter.join(", ")}`);
    console.log(`Budsjettposter: ${a.antallBudsjettposter}, sum ${kr(a.sumBudsjett)} kr`);
    console.log(`Utgifter:       ${a.antallUtgifter}, sum ${kr(a.sumUtgifter)} kr (herav fra driftskonto ${kr(a.sumUtgifterFraDriftskonto)} kr)`);
    console.log(`Timer:          ${a.antallTimer} registreringer, ${a.sumTimer} timer`);
    console.log(`Innbetalinger:  ${a.antallInnskudd}, sum ${kr(a.sumInnskudd)} kr`);
    console.log(`Saldo driftskonto etter import: ${kr(a.saldoDriftskonto)} kr`);
    console.log(`Lister/tabeller: ${a.antallTabeller}`);
    console.log("Per person:");
    for (const p of a.perPerson) {
      console.log(
        `  ${p.navn.padEnd(8)} innskudd ${kr(p.innskudd).padStart(12)}  utlegg ${kr(p.utlegg).padStart(11)}  investert ${kr(p.investert).padStart(12)}  timer ${String(p.timer).padStart(5)}`
      );
    }

    if (!utfor) {
      console.log("\nTørrkjøring: ingenting er skrevet. Legg til --utfor for å importere.");
      return;
    }

    const { eiendomId: nyEiendomId } = await kjorRegnearkImport(prisma, plan, { eiendomId });
    console.log(`\nImportert. Eiendom #${nyEiendomId}: /admin/boliger/${nyEiendomId}/oversikt`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
