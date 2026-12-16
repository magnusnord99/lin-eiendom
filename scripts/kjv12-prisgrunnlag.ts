// Skriver ut sum av budsjett og utgifter per kategori og per delprosjekt for en
// eiendom, som grunnlag for å rette enhetsprisene i oppussingskatalogen.
// Kun lesing.
//
//   npx tsx scripts/kjv12-prisgrunnlag.ts                  # eiendom 1
//   npx tsx scripts/kjv12-prisgrunnlag.ts --eiendom-id 2
//
// Leser DATABASE_URL og TURSO_AUTH_TOKEN fra miljøet.
import "dotenv/config";
import { PrismaClient } from "../app/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

function kr(n: number): string {
  return Math.round(n).toLocaleString("nb-NO").padStart(14);
}

function skrivSummer(tittel: string, summer: Map<string, number>) {
  console.log(`\n${tittel}`);
  const rader = [...summer.entries()].sort((a, b) => b[1] - a[1]);
  for (const [navn, sum] of rader) console.log(`${kr(sum)}  ${navn}`);
  console.log(`${kr(rader.reduce((s, [, v]) => s + v, 0))}  SUM`);
}

function legg(m: Map<string, number>, nokkel: string, verdi: number) {
  m.set(nokkel, (m.get(nokkel) ?? 0) + verdi);
}

async function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf("--eiendom-id");
  const eiendomId = i >= 0 ? Number(args[i + 1]) : 1;
  if (!Number.isInteger(eiendomId)) throw new Error("--eiendom-id må være et heltall.");

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL er ikke satt.");
  const prisma = new PrismaClient({
    adapter: new PrismaLibSql({ url, authToken: process.env.TURSO_AUTH_TOKEN }),
  });
  console.log(`Database: ${url.startsWith("file:") ? url : new URL(url).host}, eiendom ${eiendomId}`);

  try {
    const poster = await prisma.budsjettpost.findMany({
      where: { delprosjekt: { eiendomId } },
      include: { delprosjekt: { select: { navn: true } } },
    });
    const bKategori = new Map<string, number>();
    const bDelprosjekt = new Map<string, number>();
    for (const p of poster) {
      const sum = p.pris * p.antall;
      legg(bKategori, p.kategori, sum);
      legg(bDelprosjekt, p.delprosjekt.navn, sum);
    }
    skrivSummer("Budsjett per kategori (kr)", bKategori);
    skrivSummer("Budsjett per delprosjekt (kr)", bDelprosjekt);

    const utgifter = await prisma.utgift.findMany({
      where: { eiendomId },
      include: { delprosjekt: { select: { navn: true } } },
    });
    const uKategori = new Map<string, number>();
    const uDelprosjekt = new Map<string, number>();
    for (const u of utgifter) {
      legg(uKategori, u.kategori, u.belop);
      legg(uDelprosjekt, u.delprosjekt?.navn ?? "(uten delprosjekt)", u.belop);
    }
    skrivSummer("Utgifter per kategori (kr)", uKategori);
    skrivSummer("Utgifter per delprosjekt (kr)", uDelprosjekt);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
