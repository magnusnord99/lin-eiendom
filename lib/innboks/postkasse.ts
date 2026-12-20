import type { PrismaClient } from "@/app/generated/prisma/client";
import { lokalDel, POSTKASSE_ADRESSE_MONSTER } from "./adresse";
import { FELLES_ADRESSE, type LagreVedlegg } from "./mottak";

export const MAPPER = ["innboks", "sendt", "arkiv", "spam", "papirkurv"] as const;
export type Mappe = (typeof MAPPER)[number];
export const MAPPENAVN: Record<Mappe, string> = { innboks: "Innboks", sendt: "Sendt", arkiv: "Arkiv", spam: "Spam", papirkurv: "Papirkurv" };
// «Sendt» er der samtaler vi selv har startet ligger til noen svarer; ingenting flyttes dit for hånd.
export const UGYLDIG_MAPPE = "Ugyldig mappe.";
export const TRADER_PER_SIDE = 50;

export const POSTKASSE_FEIL = "Fant ikke postkassen.";
export const POSTKASSE_UGYLDIG_ADRESSE = "Adressen kan bare ha små bokstaver, tall, punktum, bindestrek og understrek.";
export const POSTKASSE_OPPTATT = "Adressen er allerede i bruk.";
export const POSTKASSE_BRUKER_HAR = "Brukeren har allerede en postkasse.";
export const POSTKASSE_RESERVERT = "Den adressen er reservert. Velg en annen.";
export const TRAD_FEIL = "Fant ikke samtalen.";

export function erMappe(verdi: unknown): verdi is Mappe {
  return typeof verdi === "string" && (MAPPER as readonly string[]).includes(verdi);
}

// En bruker ser sin egen postkasse og alle felles postkasser.
export function tilgangsfilter(brukerId: number) {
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

export const MAKS_SOK = 100;

// Varianter av søkeordet. SQLite skiller bare store og små bokstaver i a–z likt,
// så «Ørsta» og «ørsta» må søkes på hver for seg.
function sokevarianter(sok: string): string[] {
  const lite = sok.toLocaleLowerCase("nb-NO");
  const stor = lite.charAt(0).toLocaleUpperCase("nb-NO") + lite.slice(1);
  return [...new Set([sok, lite, stor, sok.toLocaleUpperCase("nb-NO")])];
}

// Listen i en mappe, eller søketreff i hele postkassen. `antall` vokser når brukeren
// blar videre, så listen blir lengre i stedet for å bytte side.
export async function hentListe(
  prisma: PrismaClient,
  brukerId: number,
  input: { postkasseId: number; mappe: Mappe; sok?: string | null; antall: number }
) {
  const sok = input.sok?.replace(/\s+/g, " ").trim().slice(0, MAKS_SOK) ?? "";
  const treff = sokevarianter(sok).flatMap((v) => [
    { emne: { contains: v } },
    { sisteFra: { contains: v } },
    { utdrag: { contains: v } },
    { eposter: { some: { OR: [{ fraNavn: { contains: v } }, { fraAdresse: { contains: v } }, { til: { contains: v } }, { tekst: { contains: v } }] } } },
  ]);
  const where = {
    postkasseId: input.postkasseId,
    postkasse: tilgangsfilter(brukerId),
    ...(sok ? { OR: treff } : { mappe: input.mappe }),
  };
  const antall = Math.min(Math.max(1, input.antall), 1000);
  const [trader, totalt] = await Promise.all([
    prisma.epostTrad.findMany({ where, orderBy: [{ sistAktivitet: "desc" }, { id: "desc" }], take: antall }),
    prisma.epostTrad.count({ where }),
  ]);
  return { trader, totalt, sok };
}

// Samtalen over og under i samme mappe, til pilene i lesevisningen.
export async function hentNaboer(
  prisma: PrismaClient,
  brukerId: number,
  trad: { id: number; postkasseId: number; mappe: string; sistAktivitet: Date }
): Promise<{ nyere: number | null; eldre: number | null }> {
  const felles = { postkasseId: trad.postkasseId, mappe: trad.mappe, postkasse: tilgangsfilter(brukerId), id: { not: trad.id } };
  const [nyere, eldre] = await Promise.all([
    prisma.epostTrad.findFirst({
      where: { ...felles, OR: [{ sistAktivitet: { gt: trad.sistAktivitet } }, { sistAktivitet: trad.sistAktivitet, id: { gt: trad.id } }] },
      orderBy: [{ sistAktivitet: "asc" }, { id: "asc" }],
      select: { id: true },
    }),
    prisma.epostTrad.findFirst({
      where: { ...felles, OR: [{ sistAktivitet: { lt: trad.sistAktivitet } }, { sistAktivitet: trad.sistAktivitet, id: { lt: trad.id } }] },
      orderBy: [{ sistAktivitet: "desc" }, { id: "desc" }],
      select: { id: true },
    }),
  ]);
  return { nyere: nyere?.id ?? null, eldre: eldre?.id ?? null };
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
  if (mappe === "sendt") throw new Error(UGYLDIG_MAPPE);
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

// Adresser som ikke kan tas som personlig postkasse: felleskassen og adresser
// som andre e-posttjenere forventer at går til den som drifter domenet.
const RESERVERTE = new Set([FELLES_ADRESSE, "noreply", "no-reply", "postmaster", "abuse", "admin", "hostmaster", "webmaster", "mailer-daemon"]);

// Forslag til adresse ut fra fornavnet: «Kari Nordmann» gir «kari».
export function foreslaaAdresse(navn: string): string {
  const fornavn = navn.trim().split(/\s+/)[0] ?? "";
  return fornavn
    .toLowerCase()
    .replace(/æ/g, "ae")
    .replace(/ø/g, "o")
    .replace(/å/g, "a")
    .normalize("NFD")
    .replace(/[^a-z0-9]/g, "");
}

// Felleskassen skal alltid finnes, så e-post uten egen postkasse har et sted å gå.
export async function sikreFelleskasse(prisma: PrismaClient): Promise<void> {
  await prisma.postkasse.upsert({
    where: { adresse: FELLES_ADRESSE },
    update: {},
    create: { adresse: FELLES_ADRESSE, navn: "Felles" },
  });
}

export async function harEgenPostkasse(prisma: PrismaClient, brukerId: number): Promise<boolean> {
  return (await prisma.postkasse.findUnique({ where: { brukerId }, select: { id: true } })) != null;
}

// Brukeren oppretter sin egen personlige postkasse med adressen de har valgt.
export async function opprettEgenPostkasse(prisma: PrismaClient, brukerId: number, adresse: string): Promise<void> {
  const ren = adresse.trim().toLowerCase();
  if (RESERVERTE.has(ren)) throw new Error(POSTKASSE_RESERVERT);

  const bruker = await prisma.adminUser.findUnique({ where: { id: brukerId }, select: { navn: true } });
  if (!bruker) throw new Error(POSTKASSE_FEIL);

  await opprettPostkasse(prisma, { adresse: ren, navn: bruker.navn, brukerId });
  await flyttFraFelleskassen(prisma, ren);
}

function lesAdresser(json: string): string[] {
  try {
    const verdi: unknown = JSON.parse(json);
    return Array.isArray(verdi) ? verdi.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

// E-post som kom til adressen før postkassen fantes, havnet i felleskassen.
// Samtalene den e-posten ligger i, flyttes til den nye postkassen.
async function flyttFraFelleskassen(prisma: PrismaClient, adresse: string): Promise<void> {
  const [felles, ny] = await Promise.all([
    prisma.postkasse.findUnique({ where: { adresse: FELLES_ADRESSE } }),
    prisma.postkasse.findUnique({ where: { adresse } }),
  ]);
  if (!felles || !ny || felles.id === ny.id) return;

  const kandidater = await prisma.epost.findMany({
    where: { postkasseId: felles.id, OR: [{ til: { contains: `${adresse}` } }, { kopi: { contains: `${adresse}` } }] },
    select: { tradId: true, til: true, kopi: true },
  });
  const tradIder = [
    ...new Set(
      kandidater
        .filter((e) => [...lesAdresser(e.til), ...lesAdresser(e.kopi)].some((a) => lokalDel(a) === adresse))
        .map((e) => e.tradId)
    ),
  ];
  if (tradIder.length === 0) return;

  await prisma.$transaction([
    prisma.epost.updateMany({ where: { tradId: { in: tradIder } }, data: { postkasseId: ny.id } }),
    prisma.epostTrad.updateMany({ where: { id: { in: tradIder } }, data: { postkasseId: ny.id } }),
  ]);
}
