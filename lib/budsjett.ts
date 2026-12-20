import type { PrismaClient, Prisma, Budsjettpost } from "@/app/generated/prisma/client";
import { MAKS_BELOP, harMaksToDesimaler, rundTilOre } from "./penger";

export const BUDSJETTPOST_FEIL = "Fant ikke budsjettposten.";
export const UKATEGORISERT = "Ukategorisert";

type Klient = PrismaClient | Prisma.TransactionClient;

export type BudsjettpostInput = {
  kategori: string;
  beskrivelse: string;
  pris: number;
  antall: number;
};

// Returnerer en norsk feilmelding, eller null når posten er gyldig.
export function validerBudsjettpost(input: BudsjettpostInput): string | null {
  if (typeof input.kategori !== "string" || !input.kategori.trim()) return "Post er påkrevd.";
  if (typeof input.beskrivelse !== "string" || !input.beskrivelse.trim()) return "Beskrivelse er påkrevd.";
  if (
    typeof input.pris !== "number" ||
    !Number.isFinite(input.pris) ||
    input.pris < 0 ||
    input.pris > MAKS_BELOP ||
    !harMaksToDesimaler(input.pris)
  ) {
    return "Pris må være et beløp på 0 eller mer, med høyst to desimaler.";
  }
  if (typeof input.antall !== "number" || !Number.isFinite(input.antall) || input.antall < 0 || input.antall > 1_000_000) {
    return "Antall må være 0 eller mer.";
  }
  return null;
}

export function postSum(post: { pris: number; antall: number }): number {
  return rundTilOre(post.pris * post.antall);
}

// Holder Delprosjekt.budsjett lik summen av budsjettpostene (avrundet til hele
// kroner), slik at alt som leser budsjettet (dashboard, fortjeneste) ser samme
// tall som det detaljerte budsjettet. Uten poster røres ikke feltet, med mindre
// den siste posten nettopp ble fjernet (da nullstilles det).
export async function synkroniserDelprosjektBudsjett(
  klient: Klient,
  delprosjektId: number,
  opts: { nullstillNaarTom?: boolean } = {}
): Promise<void> {
  const poster = await klient.budsjettpost.findMany({
    where: { delprosjektId },
    select: { pris: true, antall: true },
  });

  if (poster.length === 0) {
    if (opts.nullstillNaarTom) {
      await klient.delprosjekt.update({ where: { id: delprosjektId }, data: { budsjett: null } });
    }
    return;
  }

  const sum = poster.reduce((acc, post) => acc + post.pris * post.antall, 0);
  await klient.delprosjekt.update({ where: { id: delprosjektId }, data: { budsjett: Math.round(sum) } });
}

export async function opprettBudsjettpost(
  prisma: PrismaClient,
  input: BudsjettpostInput & { delprosjektId: number }
): Promise<Budsjettpost> {
  return prisma.$transaction(async (tx) => {
    const post = await tx.budsjettpost.create({
      data: {
        delprosjektId: input.delprosjektId,
        kategori: input.kategori.trim(),
        beskrivelse: input.beskrivelse.trim(),
        pris: input.pris,
        antall: input.antall,
      },
    });
    await synkroniserDelprosjektBudsjett(tx, input.delprosjektId);
    return post;
  });
}

export async function oppdaterBudsjettpost(
  prisma: PrismaClient,
  id: number,
  input: BudsjettpostInput
): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) throw new Error(BUDSJETTPOST_FEIL);

  await prisma.$transaction(async (tx) => {
    const eksisterende = await tx.budsjettpost.findUnique({ where: { id }, select: { delprosjektId: true } });
    if (!eksisterende) throw new Error(BUDSJETTPOST_FEIL);

    await tx.budsjettpost.update({
      where: { id },
      data: {
        kategori: input.kategori.trim(),
        beskrivelse: input.beskrivelse.trim(),
        pris: input.pris,
        antall: input.antall,
      },
    });
    await synkroniserDelprosjektBudsjett(tx, eksisterende.delprosjektId);
  });
}

export async function slettBudsjettpost(prisma: PrismaClient, id: number): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) throw new Error(BUDSJETTPOST_FEIL);

  await prisma.$transaction(async (tx) => {
    const eksisterende = await tx.budsjettpost.findUnique({ where: { id }, select: { delprosjektId: true } });
    if (!eksisterende) throw new Error(BUDSJETTPOST_FEIL);

    await tx.budsjettpost.delete({ where: { id } });
    await synkroniserDelprosjektBudsjett(tx, eksisterende.delprosjektId, { nullstillNaarTom: true });
  });
}

function kategoriNokkel(kategori: string): string {
  return kategori.trim().toLocaleLowerCase("nb-NO");
}

export type BudsjettKategori = {
  kategori: string;
  budsjett: number;
  faktisk: number;
  poster: Array<{ id: number; beskrivelse: string; pris: number; antall: number; sum: number }>;
};

export type BudsjettDelprosjekt = {
  id: number;
  navn: string;
  status: string;
  // Delprosjektets budsjett: sum av poster, eller et manuelt satt beløp uten poster.
  budsjett: number | null;
  harPoster: boolean;
  faktisk: number;
  timer: number;
  kategorier: BudsjettKategori[];
};

export type BudsjettOversikt = {
  delprosjekter: BudsjettDelprosjekt[];
  // Utgifter ført direkte på eiendommen, uten delprosjekt.
  faktiskUtenDelprosjekt: number;
  totalBudsjett: number;
  totalFaktisk: number;
  totalTimer: number;
};

// Budsjett mot faktisk forbruk for en eiendom, brutt ned per delprosjekt og per
// post (kategori). En utgift treffer en post når delprosjektet er det samme og
// utgiftens kategori er lik postens navn (uavhengig av store/små bokstaver).
export async function hentBudsjettForEiendom(prisma: PrismaClient, eiendomId: number): Promise<BudsjettOversikt> {
  const [delprosjekter, utgifter, timer] = await Promise.all([
    prisma.delprosjekt.findMany({
      where: { eiendomId },
      include: { budsjettposter: { orderBy: { id: "asc" } } },
      orderBy: { id: "asc" },
    }),
    prisma.utgift.findMany({
      where: { eiendomId },
      select: { delprosjektId: true, kategori: true, belop: true },
    }),
    prisma.timeregistrering.findMany({
      where: { delprosjekt: { eiendomId } },
      select: { delprosjektId: true, antallTimer: true },
    }),
  ]);

  const timerPerDelprosjekt = new Map<number, number>();
  for (const rad of timer) {
    timerPerDelprosjekt.set(rad.delprosjektId, (timerPerDelprosjekt.get(rad.delprosjektId) ?? 0) + rad.antallTimer);
  }

  let faktiskUtenDelprosjekt = 0;
  const utgifterPerDelprosjekt = new Map<number, Array<{ kategori: string; belop: number }>>();
  for (const rad of utgifter) {
    if (rad.delprosjektId == null) {
      faktiskUtenDelprosjekt += rad.belop;
      continue;
    }
    const liste = utgifterPerDelprosjekt.get(rad.delprosjektId) ?? [];
    liste.push({ kategori: rad.kategori, belop: rad.belop });
    utgifterPerDelprosjekt.set(rad.delprosjektId, liste);
  }

  const resultat: BudsjettDelprosjekt[] = delprosjekter.map((delprosjekt) => {
    const kategorier = new Map<string, BudsjettKategori>();

    for (const post of delprosjekt.budsjettposter) {
      const nokkel = kategoriNokkel(post.kategori);
      const kategori = kategorier.get(nokkel) ?? { kategori: post.kategori, budsjett: 0, faktisk: 0, poster: [] };
      const sum = postSum(post);
      kategori.poster.push({ id: post.id, beskrivelse: post.beskrivelse, pris: post.pris, antall: post.antall, sum });
      kategori.budsjett += sum;
      kategorier.set(nokkel, kategori);
    }

    let faktisk = 0;
    for (const utgift of utgifterPerDelprosjekt.get(delprosjekt.id) ?? []) {
      faktisk += utgift.belop;
      const nokkel = kategoriNokkel(utgift.kategori);
      const kategori = kategorier.get(nokkel) ?? { kategori: utgift.kategori.trim(), budsjett: 0, faktisk: 0, poster: [] };
      kategori.faktisk += utgift.belop;
      kategorier.set(nokkel, kategori);
    }

    return {
      id: delprosjekt.id,
      navn: delprosjekt.navn,
      status: delprosjekt.status,
      budsjett: delprosjekt.budsjett,
      harPoster: delprosjekt.budsjettposter.length > 0,
      faktisk: rundTilOre(faktisk),
      timer: timerPerDelprosjekt.get(delprosjekt.id) ?? 0,
      kategorier: [...kategorier.values()]
        .map((k) => ({ ...k, budsjett: rundTilOre(k.budsjett), faktisk: rundTilOre(k.faktisk) }))
        .sort((a, b) => b.budsjett - a.budsjett || b.faktisk - a.faktisk || a.kategori.localeCompare(b.kategori, "nb-NO")),
    };
  });

  return {
    delprosjekter: resultat,
    faktiskUtenDelprosjekt: rundTilOre(faktiskUtenDelprosjekt),
    totalBudsjett: resultat.reduce((sum, d) => sum + (d.budsjett ?? 0), 0),
    totalFaktisk: rundTilOre(resultat.reduce((sum, d) => sum + d.faktisk, 0) + faktiskUtenDelprosjekt),
    totalTimer: resultat.reduce((sum, d) => sum + d.timer, 0),
  };
}

// Kategoriforslag til utgiftsskjemaet: navnene på budsjettpostene per delprosjekt.
export async function hentKategoriforslag(prisma: PrismaClient, eiendomId: number): Promise<string[]> {
  const [poster, utgifter] = await Promise.all([
    prisma.budsjettpost.findMany({
      where: { delprosjekt: { eiendomId } },
      select: { kategori: true },
      distinct: ["kategori"],
    }),
    prisma.utgift.findMany({ where: { eiendomId }, select: { kategori: true }, distinct: ["kategori"] }),
  ]);

  const unike = new Map<string, string>();
  for (const rad of [...poster, ...utgifter]) {
    const nokkel = kategoriNokkel(rad.kategori);
    if (nokkel && !unike.has(nokkel)) unike.set(nokkel, rad.kategori.trim());
  }

  return [...unike.values()].sort((a, b) => a.localeCompare(b, "nb-NO"));
}

// Planlagt oppussingskostnad for en eiendom: det detaljerte budsjettet (sum av
// delprosjektene) når det finnes, ellers kostnadsrammen satt på eiendommen.
export function planlagtKostnad(detaljertBudsjett: number, budsjettRamme: number | null | undefined): number {
  return detaljertBudsjett > 0 ? detaljertBudsjett : budsjettRamme ?? 0;
}
