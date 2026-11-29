// Oppretter den aller første brukeren når databasen ikke har noen som kan logge
// inn, og skriver ut en engangslenke der hen velger passord selv. Alle andre
// brukere inviteres deretter fra /admin/brukere.
//
//   npx tsx scripts/opprett-forste-admin.ts <epost> <navn> [--base https://yappucci.no]
import "dotenv/config";
import { PrismaClient } from "@/app/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { inviterBruker, fornyInvitasjon, invitasjonslenke, normaliserEpost, validerInvitasjon } from "@/lib/invitasjon";
import { harBrukeligPassord } from "@/lib/password";

async function main() {
  const args = process.argv.slice(2);
  const baseIndeks = args.indexOf("--base");
  const base = baseIndeks >= 0 ? args[baseIndeks + 1] : process.env.NEXTAUTH_URL;
  const [epost, navn] = args.filter((arg, i) => !arg.startsWith("--") && (baseIndeks < 0 || i !== baseIndeks + 1));

  if (!epost || !navn || !base) {
    console.error("Bruk: npx tsx scripts/opprett-forste-admin.ts <epost> <navn> [--base <url>]");
    process.exit(2);
  }
  const feil = validerInvitasjon({ navn, epost, rolle: "eier" });
  if (feil) throw new Error(feil);

  const prisma = new PrismaClient({
    adapter: new PrismaLibSql({ url: process.env.DATABASE_URL ?? "file:./dev.db", authToken: process.env.TURSO_AUTH_TOKEN }),
  });
  try {
    const brukere = await prisma.adminUser.findMany({ select: { passord: true } });
    if (brukere.some((bruker) => harBrukeligPassord(bruker.passord))) {
      throw new Error("Det finnes allerede en bruker som kan logge inn. Inviter nye brukere fra /admin/brukere.");
    }
    // Kjøres skriptet på nytt for samme e-post (lenken gikk tapt eller utløp), lages
    // en ny lenke i stedet for en ny bruker.
    const eksisterende = await prisma.adminUser.findUnique({ where: { brukernavn: normaliserEpost(epost) } });
    const { token, utloper } = eksisterende
      ? await fornyInvitasjon(prisma, eksisterende.id)
      : await inviterBruker(prisma, { navn, epost, rolle: "eier" });
    console.log(`${eksisterende ? "Ny lenke for" : "Opprettet"} ${navn} <${epost}> som eier. Velg passord her (gyldig til ${utloper.toISOString().slice(0, 10)}, én gang):`);
    console.log(invitasjonslenke(base, token));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
