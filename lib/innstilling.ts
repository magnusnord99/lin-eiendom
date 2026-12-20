import type { PrismaClient } from "@/app/generated/prisma/client";

export const INNSTILLING_FEIL = "Ugyldig prosentfordeling.";

export async function hentInnstilling(
  prisma: PrismaClient
): Promise<{ arbeidstimerAndelProsent: number; kapitalAndelProsent: number }> {
  const rad = await prisma.innstilling.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, arbeidstimerAndelProsent: 10, kapitalAndelProsent: 10 },
  });

  return {
    arbeidstimerAndelProsent: rad.arbeidstimerAndelProsent,
    kapitalAndelProsent: rad.kapitalAndelProsent,
  };
}

export async function oppdaterInnstilling(
  prisma: PrismaClient,
  input: { arbeidstimerAndelProsent: number; kapitalAndelProsent: number }
): Promise<void> {
  const { arbeidstimerAndelProsent, kapitalAndelProsent } = input;

  if (
    !Number.isFinite(arbeidstimerAndelProsent) ||
    !Number.isFinite(kapitalAndelProsent) ||
    arbeidstimerAndelProsent < 0 ||
    arbeidstimerAndelProsent > 100 ||
    kapitalAndelProsent < 0 ||
    kapitalAndelProsent > 100 ||
    arbeidstimerAndelProsent + kapitalAndelProsent > 100
  ) {
    throw new Error(INNSTILLING_FEIL);
  }

  // Bygg skrivepayloaden fra navngitte felt. Aldri spre `input` direkte inn i
  // Prisma-kallet: inputs TypeScript-type stopper ikke en kaller fra å sende
  // et ekstra runtime-felt (f.eks. id) som ville overstyrt singleton-raden.
  const felter = {
    arbeidstimerAndelProsent,
    kapitalAndelProsent,
  };

  await prisma.innstilling.upsert({
    where: { id: 1 },
    update: felter,
    create: { id: 1, ...felter },
  });
}

export type KalkyleStandard = {
  rente: number;
  belaaningsgrad: number;
  lopetidAar: number;
  salgskostnadProsent: number;
  skattProsent: number;
  ledighetProsent: number;
  vedlikeholdProsent: number;
  leiePerM2: number;
};

export const KALKYLE_FEIL = "Ugyldige standardverdier.";

export async function hentKalkyleStandard(prisma: PrismaClient): Promise<KalkyleStandard> {
  const rad = await prisma.innstilling.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, arbeidstimerAndelProsent: 10, kapitalAndelProsent: 10 },
  });

  return {
    rente: rad.kalkyleRente,
    belaaningsgrad: rad.kalkyleBelaaningsgrad,
    lopetidAar: rad.kalkyleLopetidAar,
    salgskostnadProsent: rad.kalkyleSalgskostnadProsent,
    skattProsent: rad.kalkyleSkattProsent,
    ledighetProsent: rad.kalkyleLedighetProsent,
    vedlikeholdProsent: rad.kalkyleVedlikeholdProsent,
    leiePerM2: rad.kalkyleLeiePerM2,
  };
}

function erProsent(v: number): boolean {
  return Number.isFinite(v) && v >= 0 && v <= 100;
}

export async function oppdaterKalkyleStandard(prisma: PrismaClient, input: KalkyleStandard): Promise<void> {
  if (
    !erProsent(input.rente) ||
    !erProsent(input.belaaningsgrad) ||
    !erProsent(input.salgskostnadProsent) ||
    !erProsent(input.skattProsent) ||
    !erProsent(input.ledighetProsent) ||
    !erProsent(input.vedlikeholdProsent) ||
    !Number.isInteger(input.lopetidAar) || input.lopetidAar < 1 || input.lopetidAar > 50 ||
    !Number.isInteger(input.leiePerM2) || input.leiePerM2 < 0
  ) {
    throw new Error(KALKYLE_FEIL);
  }

  // Navngitte felt, aldri spre input inn i Prisma-kallet.
  const felter = {
    kalkyleRente: input.rente,
    kalkyleBelaaningsgrad: input.belaaningsgrad,
    kalkyleLopetidAar: input.lopetidAar,
    kalkyleSalgskostnadProsent: input.salgskostnadProsent,
    kalkyleSkattProsent: input.skattProsent,
    kalkyleLedighetProsent: input.ledighetProsent,
    kalkyleVedlikeholdProsent: input.vedlikeholdProsent,
    kalkyleLeiePerM2: input.leiePerM2,
  };

  await prisma.innstilling.upsert({
    where: { id: 1 },
    update: felter,
    create: { id: 1, arbeidstimerAndelProsent: 10, kapitalAndelProsent: 10, ...felter },
  });
}

// ---------- Kjøpskriterier ----------

// Hva som gjør en bolig aktuell for selskapet. Claude leser teksten før den leter etter
// eller vurderer boliger, så eierne slipper å gjenta det i hver samtale.
export const KJOPSKRITERIER_FEIL = "Kjøpskriteriene kan være på høyst 10 000 tegn.";
export const MAKS_KJOPSKRITERIER = 10_000;

// Brukes til eierne har skrevet sine egne.
export const STANDARD_KJOPSKRITERIER = `Yappuccino AS kjøper boliger i Ålesund-området, pusser opp og selger eller leier ut.
- Eieform: selveier. Andels- og aksjeleiligheter passer dårlig fordi kjøperen er et AS.
- Vi vil pusse opp selv. Se etter boliger med utdatert standard der lett oppussing (kjøkken, bad, overflater) løfter verdien. Unngå boliger som trenger tungt arbeid på konstruksjon, tak eller drenering, med mindre prisen tydelig tar høyde for det.
- Tell bare soverom og areal som er godkjent for varig opphold. Loft, kjeller og boder som ikke er godkjent gir ikke salgsverdi.
- Lav pris per m² er ikke et argument alene. Regn alltid kjøp, omkostninger og oppussing mot en realistisk verdi etterpå, med kalkylen i appen.
- Si fra om bud som er inne, TG2- og TG3-avvik og annet som må sjekkes før bud.
- Krav til fortjeneste er ikke satt ennå. Spør eierne før du forkaster en bolig på grunn av margin.`;

export async function hentKjopskriterier(prisma: PrismaClient): Promise<{ tekst: string; erStandard: boolean }> {
  const rad = await prisma.innstilling.findUnique({ where: { id: 1 }, select: { kjopskriterier: true } });
  const lagret = rad?.kjopskriterier.trim() ?? "";
  return lagret === "" ? { tekst: STANDARD_KJOPSKRITERIER, erStandard: true } : { tekst: lagret, erStandard: false };
}

// Tom tekst setter kriteriene tilbake til standardteksten.
export async function oppdaterKjopskriterier(prisma: PrismaClient, tekst: string): Promise<void> {
  if (typeof tekst !== "string" || tekst.length > MAKS_KJOPSKRITERIER) throw new Error(KJOPSKRITERIER_FEIL);
  const kjopskriterier = tekst.trim();
  await prisma.innstilling.upsert({
    where: { id: 1 },
    update: { kjopskriterier },
    create: { id: 1, arbeidstimerAndelProsent: 10, kapitalAndelProsent: 10, kjopskriterier },
  });
}

export const DISPONIBELT_FEIL = "Beløpet må være hele kroner.";

// Penger selskapet har tilgjengelig nå, eller null når det ikke er oppgitt.
export async function hentDisponibelt(prisma: PrismaClient): Promise<number | null> {
  const rad = await prisma.innstilling.findUnique({ where: { id: 1 }, select: { disponibeltBelop: true } });
  return rad?.disponibeltBelop ?? null;
}

export async function oppdaterDisponibelt(prisma: PrismaClient, belop: number | null): Promise<void> {
  if (belop !== null && (!Number.isInteger(belop) || Math.abs(belop) > 1_000_000_000)) throw new Error(DISPONIBELT_FEIL);
  await prisma.innstilling.upsert({
    where: { id: 1 },
    update: { disponibeltBelop: belop },
    create: { id: 1, arbeidstimerAndelProsent: 10, kapitalAndelProsent: 10, disponibeltBelop: belop },
  });
}
