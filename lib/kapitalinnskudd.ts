import type { PrismaClient, Kapitalinnskudd } from "@/app/generated/prisma/client";
import { rundTilOre } from "./penger";

export const KAPITALINNSKUDD_FEIL = "Fant ikke innskuddet.";

// Vises for innskudd uten eier (brukerId = null), f.eks. et lån satt inn på
// driftskontoen. Slike innskudd øker saldoen, men gir ingen eierandel.
export const INNSKUDD_UTEN_EIER_NAVN = "Lån / annet";

export async function opprettKapitalinnskudd(
  prisma: PrismaClient,
  input: { eiendomId: number; brukerId: number | null; dato: Date; belop: number; beskrivelse?: string }
): Promise<Kapitalinnskudd> {
  return prisma.kapitalinnskudd.create({
    data: {
      eiendomId: input.eiendomId,
      brukerId: input.brukerId,
      dato: input.dato,
      belop: input.belop,
      beskrivelse: input.beskrivelse,
    },
  });
}

export async function hentInnskuddForEiendom(
  prisma: PrismaClient,
  eiendomId: number
): Promise<
  Array<{
    id: number;
    dato: Date;
    belop: number;
    beskrivelse: string | null;
    brukerId: number | null;
    brukerNavn: string;
  }>
> {
  const rader = await prisma.kapitalinnskudd.findMany({
    where: { eiendomId },
    include: { bruker: true },
    orderBy: [{ dato: "desc" }, { id: "desc" }],
  });

  return rader.map((rad) => ({
    id: rad.id,
    dato: rad.dato,
    belop: rad.belop,
    beskrivelse: rad.beskrivelse,
    brukerId: rad.brukerId,
    brukerNavn: rad.bruker?.navn ?? INNSKUDD_UTEN_EIER_NAVN,
  }));
}

export type Eierandel = {
  brukerId: number;
  brukerNavn: string;
  // Innbetalt til driftskontoen.
  innskudd: number;
  // Utgifter eieren har betalt av egen lomme (ikke fra driftskontoen).
  utlegg: number;
  // Samlet investert: innskudd + utlegg. Dette er grunnlaget for kapitalandelen.
  belop: number;
  andelProsent: number;
};

// Kapitalandel per eier. En eiers investering er det hen har satt inn på
// driftskontoen pluss utgifter hen har betalt selv — samme definisjon som
// «Investeringer master» i det gamle regnearket. Andelene regnes kun mellom
// eierne (summerer til 100 %); innskudd uten eier (lån) holdes utenfor.
export async function beregnEierandeler(prisma: PrismaClient, eiendomId: number): Promise<Eierandel[]> {
  const eiere = await prisma.adminUser.findMany({ where: { rolle: "eier" } });
  const eierIder = [...new Set(eiere.map((e) => e.id))];

  const [innskudd, utlegg] = await Promise.all([
    prisma.kapitalinnskudd.findMany({
      where: { eiendomId, brukerId: { in: eierIder } },
      select: { brukerId: true, belop: true },
    }),
    prisma.utgift.findMany({
      where: { eiendomId, betaltAvBrukerId: { in: eierIder } },
      select: { betaltAvBrukerId: true, belop: true },
    }),
  ]);

  const innskuddPerBruker = new Map<number, number>();
  for (const rad of innskudd) {
    if (rad.brukerId == null) continue;
    innskuddPerBruker.set(rad.brukerId, (innskuddPerBruker.get(rad.brukerId) ?? 0) + rad.belop);
  }

  const utleggPerBruker = new Map<number, number>();
  for (const rad of utlegg) {
    if (rad.betaltAvBrukerId == null) continue;
    utleggPerBruker.set(rad.betaltAvBrukerId, (utleggPerBruker.get(rad.betaltAvBrukerId) ?? 0) + rad.belop);
  }

  const rader = eiere.map((eier) => {
    const eierInnskudd = innskuddPerBruker.get(eier.id) ?? 0;
    const eierUtlegg = rundTilOre(utleggPerBruker.get(eier.id) ?? 0);
    return {
      brukerId: eier.id,
      brukerNavn: eier.navn,
      innskudd: eierInnskudd,
      utlegg: eierUtlegg,
      belop: rundTilOre(eierInnskudd + eierUtlegg),
    };
  });

  const totalBelop = rader.reduce((sum, rad) => sum + rad.belop, 0);

  return rader
    .map((rad) => ({ ...rad, andelProsent: totalBelop > 0 ? (rad.belop / totalBelop) * 100 : 0 }))
    .sort((a, b) => b.belop - a.belop || a.brukerNavn.localeCompare(b.brukerNavn));
}

// Saldo på eiendommens driftskonto: alt som er satt inn (fra eiere og andre
// kilder) minus utgiftene som er betalt fra driftskontoen. Utgifter en eier har
// lagt ut for selv trekkes ikke, de har aldri vært innom kontoen.
export async function beregnDriftskonto(
  prisma: PrismaClient,
  eiendomId: number
): Promise<{ innbetalt: number; betaltFraDriftskonto: number; saldo: number }> {
  const [innbetalt, betalt] = await Promise.all([
    prisma.kapitalinnskudd.aggregate({ where: { eiendomId }, _sum: { belop: true } }),
    prisma.utgift.aggregate({ where: { eiendomId, betaltAvBrukerId: null }, _sum: { belop: true } }),
  ]);

  const sumInnbetalt = innbetalt._sum.belop ?? 0;
  const sumBetalt = rundTilOre(betalt._sum.belop ?? 0);

  return {
    innbetalt: sumInnbetalt,
    betaltFraDriftskonto: sumBetalt,
    saldo: rundTilOre(sumInnbetalt - sumBetalt),
  };
}

export async function slettKapitalinnskudd(prisma: PrismaClient, id: number): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error(KAPITALINNSKUDD_FEIL);
  }

  const resultat = await prisma.kapitalinnskudd.deleteMany({ where: { id } });

  if (resultat.count === 0) {
    throw new Error(KAPITALINNSKUDD_FEIL);
  }
}

export async function harKapitalinnskudd(prisma: PrismaClient, eiendomId: number): Promise<boolean> {
  return (await prisma.kapitalinnskudd.count({ where: { eiendomId } })) > 0;
}
