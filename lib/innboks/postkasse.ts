import type { PrismaClient } from "@/app/generated/prisma/client";
import { POSTKASSE_ADRESSE_MONSTER } from "./adresse";
import type { LagreVedlegg } from "./mottak";

export const MAPPER = ["innboks", "arkiv", "spam", "papirkurv"] as const;
export type Mappe = (typeof MAPPER)[number];
export const MAPPENAVN: Record<Mappe, string> = { innboks: "Innboks", arkiv: "Arkiv", spam: "Spam", papirkurv: "Papirkurv" };
export const TRADER_PER_SIDE = 50;

export const POSTKASSE_FEIL = "Fant ikke postkassen.";
export const POSTKASSE_UGYLDIG_ADRESSE = "Adressen kan bare ha små bokstaver, tall, punktum, bindestrek og understrek.";
export const POSTKASSE_OPPTATT = "Adressen er allerede i bruk.";
export const POSTKASSE_BRUKER_HAR = "Brukeren har allerede en postkasse.";
export const TRAD_FEIL = "Fant ikke samtalen.";

export function erMappe(verdi: unknown): verdi is Mappe {
  return typeof verdi === "string" && (MAPPER as readonly string[]).includes(verdi);
}

// En bruker ser sin egen postkasse og alle felles postkasser.
function tilgangsfilter(brukerId: number) {
  return { OR: [{ brukerId }, { brukerId: null }] };
}

export async function hentPostkasser(prisma: PrismaClient, brukerId: number) {
  const postkasser = await prisma.postkasse.findMany({
    where: tilgangsfilter(brukerId),
    orderBy: [{ brukerId: { sort: "desc", nulls: "last" } }, { adresse: "asc" }],
  });
  const uleste = await prisma.epostTrad.groupBy({
    by: ["postkasseId"],
    where: { postkasseId: { in: postkasser.map((p) => p.id) }, mappe: "innboks", ulest: true },
    _count: { _all: true },
  });
  return postkasser.map((p) => ({
    id: p.id,
    adresse: p.adresse,
    navn: p.navn,
    personlig: p.brukerId != null,
    ulest: uleste.find((u) => u.postkasseId === p.id)?._count._all ?? 0,
  }));
}

// Antall uleste samtaler i innboksene brukeren ser, til merket i menyen.
export async function tellUlest(prisma: PrismaClient, brukerId: number): Promise<number> {
  return prisma.epostTrad.count({ where: { mappe: "innboks", ulest: true, postkasse: tilgangsfilter(brukerId) } });
}

export async function hentTrader(prisma: PrismaClient, brukerId: number, postkasseId: number, mappe: Mappe, side: number) {
  const where = { postkasseId, mappe, postkasse: tilgangsfilter(brukerId) };
  const [trader, totalt] = await Promise.all([
    prisma.epostTrad.findMany({
      where,
      orderBy: [{ sistAktivitet: "desc" }, { id: "desc" }],
      skip: (side - 1) * TRADER_PER_SIDE,
      take: TRADER_PER_SIDE,
    }),
    prisma.epostTrad.count({ where }),
  ]);
  return { trader, totalt };
}

export async function hentTrad(prisma: PrismaClient, brukerId: number, tradId: number) {
  return prisma.epostTrad.findFirst({
    where: { id: tradId, postkasse: tilgangsfilter(brukerId) },
    include: {
      postkasse: true,
      eposter: { orderBy: [{ tidspunkt: "asc" }, { id: "asc" }], include: { vedlegg: { orderBy: { id: "asc" } } } },
    },
  });
}

export async function flyttTrad(prisma: PrismaClient, brukerId: number, tradId: number, mappe: Mappe): Promise<void> {
  const resultat = await prisma.epostTrad.updateMany({
    where: { id: tradId, postkasse: tilgangsfilter(brukerId) },
    data: { mappe },
  });
  if (resultat.count === 0) throw new Error(TRAD_FEIL);
}

export async function settUlest(prisma: PrismaClient, brukerId: number, tradId: number, ulest: boolean): Promise<void> {
  const resultat = await prisma.epostTrad.updateMany({
    where: { id: tradId, postkasse: tilgangsfilter(brukerId) },
    data: { ulest },
  });
  if (resultat.count === 0) throw new Error(TRAD_FEIL);
}

export async function hentVedlegg(prisma: PrismaClient, brukerId: number, vedleggId: number) {
  return prisma.epostVedlegg.findFirst({
    where: { id: vedleggId, epost: { postkasse: tilgangsfilter(brukerId) } },
    include: { epost: { select: { resendId: true, tradId: true } } },
  });
}

// Prøver på nytt å lagre et vedlegg som ikke lot seg lagre ved mottak. Går bare så
// lenge e-posttjenesten fortsatt har e-posten.
export async function hentVedleggPaaNytt(
  prisma: PrismaClient,
  brukerId: number,
  vedleggId: number,
  lagreVedlegg: LagreVedlegg
): Promise<boolean> {
  const vedlegg = await hentVedlegg(prisma, brukerId, vedleggId);
  if (!vedlegg) throw new Error(TRAD_FEIL);
  if (vedlegg.blobPathname) return true;
  if (!vedlegg.epost.resendId || !vedlegg.resendVedleggId) return false;

  const sti = await lagreVedlegg(
    { resendId: vedlegg.epost.resendId },
    { id: vedlegg.resendVedleggId, filnavn: vedlegg.filnavn, mimeType: vedlegg.mimeType, storrelse: vedlegg.storrelse }
  );
  if (!sti) return false;

  // Samme e-post kan ligge i flere postkasser; alle kopiene peker på samme fil.
  await prisma.epostVedlegg.updateMany({
    where: { resendVedleggId: vedlegg.resendVedleggId, blobPathname: null, epost: { resendId: vedlegg.epost.resendId } },
    data: { blobPathname: sti },
  });
  return true;
}

export async function hentAllePostkasser(prisma: PrismaClient) {
  return prisma.postkasse.findMany({
    orderBy: [{ brukerId: { sort: "desc", nulls: "last" } }, { adresse: "asc" }],
    include: { bruker: { select: { navn: true } }, _count: { select: { trader: true } } },
  });
}

export async function opprettPostkasse(
  prisma: PrismaClient,
  input: { adresse: string; navn: string; brukerId: number | null }
): Promise<void> {
  const adresse = input.adresse.trim().toLowerCase();
  const navn = input.navn.trim();
  if (!POSTKASSE_ADRESSE_MONSTER.test(adresse) || adresse.length > 64 || !navn) throw new Error(POSTKASSE_UGYLDIG_ADRESSE);

  if (await prisma.postkasse.findUnique({ where: { adresse } })) throw new Error(POSTKASSE_OPPTATT);
  if (input.brukerId != null) {
    if (!(await prisma.adminUser.findUnique({ where: { id: input.brukerId } }))) throw new Error(POSTKASSE_FEIL);
    if (await prisma.postkasse.findUnique({ where: { brukerId: input.brukerId } })) throw new Error(POSTKASSE_BRUKER_HAR);
  }

  await prisma.postkasse.create({ data: { adresse, navn, brukerId: input.brukerId } });
}
