import type { PrismaClient, Kandidat, Scenario, ScenarioPost } from "@/app/generated/prisma/client";
import { beregnKalkyle, beregnStresstest, type Kalkyle, type KalkyleInput, type Stresstest } from "../kalkyle";
import { hentKalkyleStandard, type KalkyleStandard } from "../innstilling";
import { LAAN_TYPER, type LaanType } from "../okonomi";
import { PAKKE_FEIL } from "../oppussingspakke";
import { MAKS_BELOP } from "../penger";

// Kandidater: boliger som vurderes før kjøp, med ett eller flere oppussingsscenarier.

export const KANDIDAT_STATUSER = ["ny", "vurderes", "bud_lagt", "forkastet", "kjopt"] as const;
export type KandidatStatus = (typeof KANDIDAT_STATUSER)[number];
export const KANDIDAT_STATUS_LABELS: Record<KandidatStatus, string> = {
  ny: "Ny",
  vurderes: "Vurderes",
  bud_lagt: "Bud lagt",
  forkastet: "Forkastet",
  kjopt: "Kjøpt",
};

export const KANDIDAT_FEIL = "Fant ikke kandidaten.";
export const SCENARIO_FEIL = "Fant ikke scenariet.";
export const STATUS_FEIL = "Ugyldig status.";
export const KJOPT_STATUS_FEIL = "Status «Kjøpt» settes ved å gjøre kandidaten om til eiendom.";
export const SISTE_SCENARIO_FEIL = "Kandidaten må ha minst ett scenario.";
export const ADRESSE_FEIL = "Adressen må være mellom 1 og 200 tegn.";
export const TEKST_FEIL = "Teksten er for lang.";
export const KOORDINAT_FEIL = "Ugyldige koordinater.";
export const BELOP_FEIL = "Beløp må være hele kroner, fra 0 og oppover.";
export const PROSENT_FEIL = "Prosent må være et tall fra 0 til 100.";
export const LOPETID_FEIL = "Løpetiden må være et helt antall år fra 1 til 50.";
export const LAANTYPE_FEIL = "Ugyldig lånetype.";
export const HELTALL_FEIL = "Areal, rom og byggeår må være hele tall fra 0 og oppover.";
export const SCENARIONAVN_FEIL = "Navnet må være mellom 1 og 100 tegn.";
export const OPPUSSINGSVALG_FEIL = "Velg om boligen skal pusses opp eller ikke.";
export const BYGGETID_FEIL = "Byggetiden må være fra 0 til 120 måneder.";
// En kostnad brukeren selv har navngitt lagres som en post uten pakke, med denne enheten.
export const EGEN_ENHET = "egen";
export const EGEN_NAVN_FEIL = "Navnet på kostnaden må være mellom 1 og 100 tegn.";
export const EGEN_FINNES_FEIL = "Det finnes allerede en kostnad med dette navnet.";
export const STRATEGI_FEIL = "Ugyldig valg. Velg leie ut eller selge.";
export const UKER_FEIL = "Tiden må være fra 0 til 520 uker.";
export const KJOPSMANED_FEIL = "Ugyldig måned.";

export const STRATEGIER = ["leie", "salg"] as const;
export type Strategi = (typeof STRATEGIER)[number];
export const STRATEGI_LABELS: Record<Strategi, string> = { leie: "Leie ut", salg: "Selge" };
export const somStrategi = (verdi: string): Strategi => (verdi === "salg" ? "salg" : "leie");

const UKER_PER_MND = 52 / 12;

// Oppussingstiden i måneder når postene gjøres etter hverandre, med én desimal.
export function byggetidFraPoster(poster: Array<{ uker: number | null }>): number {
  const uker = poster.reduce((sum, p) => sum + (p.uker ?? 0), 0);
  return Math.round((uker / UKER_PER_MND) * 10) / 10;
}

// Postene som teller i kalkylen. Et scenario uten oppussing beholder kryssene sine,
// men ingen av dem regnes med.
export function gjeldendePoster<T>(scenario: { utenOppussing?: boolean; poster: T[] }): T[] {
  return scenario.utenOppussing ? [] : scenario.poster;
}

// Tiden kalkylen bruker: den overstyrte, eller summen av postene. Uten oppussing er den 0.
export function byggetidFor(scenario: { utenOppussing?: boolean; byggetidAuto: boolean; byggetidMnd: number; poster: Array<{ uker: number | null }> }): number {
  if (scenario.utenOppussing) return 0;
  return scenario.byggetidAuto ? byggetidFraPoster(scenario.poster) : scenario.byggetidMnd;
}
export const MENGDE_FEIL = "Mengden må være større enn 0.";
export const ENHETSPRIS_FEIL = "Enhetsprisen må være hele kroner, fra 0 og oppover.";

// Feilmeldinger fra denne modulen som kan vises til brukeren som de er.
export const KANDIDAT_MELDINGER: readonly string[] = [
  KANDIDAT_FEIL, SCENARIO_FEIL, STATUS_FEIL, KJOPT_STATUS_FEIL, SISTE_SCENARIO_FEIL, ADRESSE_FEIL, TEKST_FEIL, KOORDINAT_FEIL,
  BELOP_FEIL, PROSENT_FEIL, LOPETID_FEIL, LAANTYPE_FEIL, HELTALL_FEIL, SCENARIONAVN_FEIL, BYGGETID_FEIL,
  MENGDE_FEIL, ENHETSPRIS_FEIL, PAKKE_FEIL, STRATEGI_FEIL, UKER_FEIL, KJOPSMANED_FEIL, OPPUSSINGSVALG_FEIL,
  EGEN_NAVN_FEIL, EGEN_FINNES_FEIL,
];

export type KandidatFakta = {
  tittel: string; adresse: string; postnummer: string; poststed: string; lat: number; lng: number;
  boligtype: string; eieform: string; braI: number; bra: number; tomteareal: number; rom: number; soverom: number;
  byggeaar: number; energimerke: string; beskrivelse: string; bilder: string[];
  prisantydning: number; omkostninger: number; fellesgjeld: number; formuesverdi: number;
  felleskostMnd: number; kommunaleAvgAar: number; eiendomsskattAar: number;
};
export type KandidatUtkast = { finnkode: string | null; fakta: Partial<KandidatFakta>; mangler: Array<keyof KandidatFakta> };
// Felt en eier kan endre: alle i KandidatFakta unntatt bilder, pluss kjopesum, forsikringAar, annetAar,
// belaaningsgrad, rente, laanType, lopetidAar, notat.
export type KandidatEndring = Partial<Record<string, string | number | null>>;

export type KandidatRad = Kandidat;
export type ScenarioRad = Scenario & { poster: ScenarioPost[] };
export type Feltkilde = "finn" | "bruker";

// ---------- Validering ----------

type Felttype = "adresse" | "tekst" | "langTekst" | "lat" | "lng" | "heltall" | "belop" | "prosent" | "lopetid" | "laanType";

// Alle felt en eier kan endre, og hvordan de valideres.
const REDIGERBARE: Record<string, Felttype> = {
  tittel: "tekst", adresse: "adresse", postnummer: "tekst", poststed: "tekst", lat: "lat", lng: "lng",
  boligtype: "tekst", eieform: "tekst", braI: "heltall", bra: "heltall", tomteareal: "heltall", rom: "heltall",
  soverom: "heltall", byggeaar: "heltall", energimerke: "tekst", beskrivelse: "langTekst",
  prisantydning: "belop", omkostninger: "belop", fellesgjeld: "belop", formuesverdi: "belop",
  felleskostMnd: "belop", kommunaleAvgAar: "belop", eiendomsskattAar: "belop",
  kjopesum: "belop", forsikringAar: "belop", annetAar: "belop",
  belaaningsgrad: "prosent", rente: "prosent", laanType: "laanType", lopetidAar: "lopetid", notat: "langTekst",
};

// Felt som bare eieren setter, aldri et utkast fra en kilde.
const KUN_EIER = new Set(["kjopesum", "forsikringAar", "annetAar", "belaaningsgrad", "rente", "laanType", "lopetidAar", "notat"]);

const erTall =(v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const erBelop = (v: unknown): v is number => erTall(v) && Number.isInteger(v) && v >= 0 && v <= MAKS_BELOP;

function tekst(verdi: unknown, maks: number): string | null {
  if (verdi == null) return null;
  if (typeof verdi !== "string") throw new Error(TEKST_FEIL);
  const renset = verdi.trim();
  if (renset.length > maks) throw new Error(TEKST_FEIL);
  return renset === "" ? null : renset;
}

// Gir verdien som skal lagres, eller kaster med en norsk feilmelding.
function validerFelt(type: Felttype, verdi: unknown): string | number | null {
  switch (type) {
    case "adresse": {
      const renset = typeof verdi === "string" ? verdi.trim() : "";
      if (renset.length < 1 || renset.length > 200) throw new Error(ADRESSE_FEIL);
      return renset;
    }
    case "tekst":
      return tekst(verdi, MAKS_TEKST.tekst!);
    case "langTekst":
      return tekst(verdi, MAKS_TEKST.langTekst!);
    case "laanType":
      if (typeof verdi !== "string" || !(LAAN_TYPER as readonly string[]).includes(verdi)) throw new Error(LAANTYPE_FEIL);
      return verdi;
  }
  if (verdi == null) return null;
  switch (type) {
    case "lat":
      if (!erTall(verdi) || verdi < -90 || verdi > 90) throw new Error(KOORDINAT_FEIL);
      return verdi;
    case "lng":
      if (!erTall(verdi) || verdi < -180 || verdi > 180) throw new Error(KOORDINAT_FEIL);
      return verdi;
    case "heltall":
      if (!erTall(verdi) || !Number.isInteger(verdi) || verdi < 0 || verdi > MAKS_BELOP) throw new Error(HELTALL_FEIL);
      return verdi;
    case "belop":
      if (!erBelop(verdi)) throw new Error(BELOP_FEIL);
      return verdi;
    case "prosent":
      if (!erTall(verdi) || verdi < 0 || verdi > 100) throw new Error(PROSENT_FEIL);
      return verdi;
    case "lopetid":
      if (!erTall(verdi) || !Number.isInteger(verdi) || verdi < 1 || verdi > 50) throw new Error(LOPETID_FEIL);
      return verdi;
  }
}

function validerScenarionavn(navn: unknown): string {
  const renset = typeof navn === "string" ? navn.trim() : "";
  if (renset.length < 1 || renset.length > 100) throw new Error(SCENARIONAVN_FEIL);
  return renset;
}

export function lesFeltkilder(rad: { feltkilder: string }): Record<string, Feltkilde> {
  try {
    const verdi = JSON.parse(rad.feltkilder);
    if (verdi == null || typeof verdi !== "object" || Array.isArray(verdi)) return {};
    const ut: Record<string, Feltkilde> = {};
    for (const [felt, kilde] of Object.entries(verdi)) if (kilde === "finn" || kilde === "bruker") ut[felt] = kilde;
    return ut;
  } catch {
    return {};
  }
}

export function lesBilder(rad: { bilder: string }): string[] {
  try {
    const verdi = JSON.parse(rad.bilder);
    return Array.isArray(verdi) ? verdi.filter((b): b is string => typeof b === "string") : [];
  } catch {
    return [];
  }
}

// ---------- Kandidat ----------

function erUnikFeil(err: unknown): boolean {
  return typeof err === "object" && err != null && (err as { code?: unknown }).code === "P2002";
}

// Største lengde for tekstfelt, også brukt til å korte ned tekst fra en kilde.
const MAKS_TEKST: Partial<Record<Felttype, number>> = { tekst: 200, langTekst: 20_000 };

// Bare kjente felt med gyldige verdier tas med. Et felt som ikke lar seg tolke
// droppes, så et rart utkast aldri stopper innleggingen eller oppdateringen.
// For lang tekst (tittel, beskrivelse) kortes ned i stedet for å droppes.
function rensFakta(fakta: Partial<KandidatFakta>): Record<string, string | number> {
  const data: Record<string, string | number> = {};
  for (const [felt, verdi] of Object.entries(fakta)) {
    const type = Object.hasOwn(REDIGERBARE, felt) ? REDIGERBARE[felt] : undefined;
    if (!type || KUN_EIER.has(felt) || verdi == null) continue;
    const maks = MAKS_TEKST[type];
    try {
      const renset = validerFelt(type, maks != null && typeof verdi === "string" ? verdi.trim().slice(0, maks) : verdi);
      if (renset != null) data[felt] = renset;
    } catch {
      // Ugyldig verdi fra utkastet: la feltet stå tomt.
    }
  }
  return data;
}

function rensBilder(bilder: unknown): string[] {
  return Array.isArray(bilder) ? bilder.filter((b): b is string => typeof b === "string") : [];
}

export async function opprettKandidat(
  prisma: PrismaClient,
  input: { utkast: KandidatUtkast; kilde: "finn" | "manuell"; brukerId: number | null }
): Promise<{ id: number; fantes: boolean }> {
  const { utkast, kilde, brukerId } = input;
  const finnkode = utkast.finnkode?.trim() || null;

  if (finnkode) {
    const finnes = await prisma.kandidat.findUnique({ where: { finnkode }, select: { id: true } });
    if (finnes) return { id: finnes.id, fantes: true };
  }

  const data = rensFakta(utkast.fakta);
  const feltkilder: Record<string, Feltkilde> = {};
  for (const felt of Object.keys(data)) feltkilder[felt] = kilde === "finn" ? "finn" : "bruker";
  const bilder = rensBilder(utkast.fakta.bilder);

  try {
    const rad = await prisma.kandidat.create({
      data: {
        ...data,
        adresse: typeof data.adresse === "string" ? data.adresse : "Uten adresse",
        kilde,
        finnkode,
        hentet: kilde === "finn" ? new Date() : null,
        bilder: JSON.stringify(bilder),
        feltkilder: JSON.stringify(feltkilder),
        opprettetAvId: brukerId,
        scenarier: { create: { navn: "Oppussing", rekkefolge: 0 } },
      },
      select: { id: true },
    });
    return { id: rad.id, fantes: false };
  } catch (err) {
    // To samtidige innlegginger av samme annonse: den andre får den første.
    if (finnkode && erUnikFeil(err)) {
      const finnes = await prisma.kandidat.findUnique({ where: { finnkode }, select: { id: true } });
      if (finnes) return { id: finnes.id, fantes: true };
    }
    throw err;
  }
}

// Lagrer kjente felt og merker dem som satt av bruker. Ukjente felt ignoreres.
// Er én verdi ugyldig, lagres ingenting.
export async function oppdaterKandidat(prisma: PrismaClient, id: number, endring: KandidatEndring): Promise<void> {
  const rad = await prisma.kandidat.findUnique({ where: { id }, select: { feltkilder: true } });
  if (!rad) throw new Error(KANDIDAT_FEIL);

  const data: Record<string, string | number | null> = {};
  const feltkilder = lesFeltkilder(rad);
  for (const felt of Object.keys(endring)) {
    // Bare egne nøkler: «toString», «constructor» o.l. fra prototypen er ikke felt.
    if (!Object.hasOwn(REDIGERBARE, felt)) continue;
    const type = REDIGERBARE[felt];
    data[felt] = validerFelt(type, endring[felt]);
    feltkilder[felt] = "bruker";
  }
  if (Object.keys(data).length === 0) return;

  await prisma.kandidat.update({ where: { id }, data: { ...data, feltkilder: JSON.stringify(feltkilder) } });
}

// Oppdaterer en kandidat fra et nytt utkast fra FINN. Felt eieren har satt (merket «bruker») røres ikke,
// og et felt som mangler i utkastet står uendret. Gir navnene på felt som faktisk endret verdi.
export async function oppdaterFraUtkast(
  prisma: PrismaClient,
  id: number,
  utkast: KandidatUtkast
): Promise<{ endret: string[] }> {
  const rad = await prisma.kandidat.findUnique({ where: { id } });
  if (!rad) throw new Error(KANDIDAT_FEIL);

  const feltkilder = lesFeltkilder(rad);
  const nye: Record<string, string | number> = rensFakta(utkast.fakta);
  const data: Record<string, string | number> = {};
  const endret: string[] = [];
  const lagret = rad as unknown as Record<string, unknown>;

  for (const [felt, verdi] of Object.entries(nye)) {
    if (feltkilder[felt] === "bruker") continue;
    feltkilder[felt] = "finn";
    if (lagret[felt] !== verdi) {
      data[felt] = verdi;
      endret.push(felt);
    }
  }

  if (Array.isArray(utkast.fakta.bilder)) {
    const bilder = JSON.stringify(rensBilder(utkast.fakta.bilder));
    if (bilder !== rad.bilder) {
      data.bilder = bilder;
      endret.push("bilder");
    }
  }

  await prisma.kandidat.update({
    where: { id },
    data: { ...data, feltkilder: JSON.stringify(feltkilder), hentet: new Date() },
  });
  return { endret };
}

export async function settKandidatStatus(prisma: PrismaClient, id: number, status: KandidatStatus): Promise<void> {
  if (!(KANDIDAT_STATUSER as readonly string[]).includes(status)) throw new Error(STATUS_FEIL);
  // «Kjøpt» settes bare av gjorOmTilEiendom, sammen med at eiendommen opprettes.
  if (status === "kjopt") throw new Error(KJOPT_STATUS_FEIL);
  if (!(await prisma.kandidat.findUnique({ where: { id }, select: { id: true } }))) throw new Error(KANDIDAT_FEIL);
  await prisma.kandidat.update({ where: { id }, data: { status } });
}

export async function slettKandidat(prisma: PrismaClient, id: number): Promise<void> {
  if (!(await prisma.kandidat.findUnique({ where: { id }, select: { id: true } }))) throw new Error(KANDIDAT_FEIL);
  await prisma.kandidat.delete({ where: { id } });
}

// ---------- Scenario ----------

export async function opprettScenario(
  prisma: PrismaClient,
  kandidatId: number,
  navn: string,
  kopierFraId?: number
): Promise<{ id: number }> {
  const rensetNavn = validerScenarionavn(navn);
  if (!(await prisma.kandidat.findUnique({ where: { id: kandidatId }, select: { id: true } }))) throw new Error(KANDIDAT_FEIL);

  let kilde: ScenarioRad | null = null;
  if (kopierFraId != null) {
    kilde = await prisma.scenario.findFirst({ where: { id: kopierFraId, kandidatId }, include: { poster: true } });
    if (!kilde) throw new Error(SCENARIO_FEIL);
  }

  const maks = await prisma.scenario.aggregate({ where: { kandidatId }, _max: { rekkefolge: true } });
  const rad = await prisma.scenario.create({
    data: {
      kandidatId,
      navn: rensetNavn,
      rekkefolge: (maks._max.rekkefolge ?? -1) + 1,
      ...(kilde && {
        strategi: kilde.strategi,
        utenOppussing: kilde.utenOppussing,
        byggetidMnd: kilde.byggetidMnd,
        byggetidAuto: kilde.byggetidAuto,
        leieUnderOppussingMnd: kilde.leieUnderOppussingMnd,
        salgstidMnd: kilde.salgstidMnd,
        verdiEtter: kilde.verdiEtter,
        leieMnd: kilde.leieMnd,
        poster: {
          create: kilde.poster.map((p) => ({
            pakkeId: p.pakkeId, navn: p.navn, enhet: p.enhet, mengde: p.mengde, enhetspris: p.enhetspris, uker: p.uker,
          })),
        },
      }),
    },
    select: { id: true },
  });
  return { id: rad.id };
}

export async function oppdaterScenario(
  prisma: PrismaClient,
  id: number,
  endring: ScenarioEndring
): Promise<void> {
  // Navngitte felt, aldri spre endringen inn i Prisma-kallet.
  const data: {
    navn?: string; strategi?: Strategi; byggetidMnd?: number; byggetidAuto?: boolean; salgstidMnd?: number;
    verdiEtter?: number | null; leieMnd?: number | null; leieUnderOppussingMnd?: number | null; utenOppussing?: boolean;
  } = {};
  if (endring.utenOppussing !== undefined) {
    if (typeof endring.utenOppussing !== "boolean") throw new Error(OPPUSSINGSVALG_FEIL);
    data.utenOppussing = endring.utenOppussing;
  }
  if (endring.navn !== undefined) data.navn = validerScenarionavn(endring.navn);
  if (endring.strategi !== undefined) {
    if (!(STRATEGIER as readonly unknown[]).includes(endring.strategi)) throw new Error(STRATEGI_FEIL);
    data.strategi = endring.strategi;
  }
  // En byggetid overstyrer summen av pakkene; null går tilbake til summen.
  if (endring.byggetidMnd !== undefined) {
    const b = endring.byggetidMnd;
    if (b === null) {
      data.byggetidAuto = true;
    } else {
      if (!erTall(b) || b < 0 || b > 120) throw new Error(BYGGETID_FEIL);
      data.byggetidMnd = b;
      data.byggetidAuto = false;
    }
  }
  if (endring.salgstidMnd !== undefined) {
    const t = endring.salgstidMnd;
    if (!erTall(t) || t < 0 || t > 120) throw new Error(BYGGETID_FEIL);
    data.salgstidMnd = t;
  }
  for (const felt of ["verdiEtter", "leieMnd", "leieUnderOppussingMnd"] as const) {
    const verdi = endring[felt];
    if (verdi === undefined) continue;
    if (verdi !== null && !erBelop(verdi)) throw new Error(BELOP_FEIL);
    data[felt] = verdi;
  }

  if (!(await prisma.scenario.findUnique({ where: { id }, select: { id: true } }))) throw new Error(SCENARIO_FEIL);
  if (Object.keys(data).length === 0) return;
  await prisma.scenario.update({ where: { id }, data });
}

export type ScenarioEndring = {
  navn?: string; strategi?: Strategi; byggetidMnd?: number | null; salgstidMnd?: number;
  verdiEtter?: number | null; leieMnd?: number | null; leieUnderOppussingMnd?: number | null;
  utenOppussing?: boolean;
};

export async function slettScenario(prisma: PrismaClient, id: number): Promise<void> {
  const rad = await prisma.scenario.findUnique({ where: { id }, select: { kandidatId: true } });
  if (!rad) throw new Error(SCENARIO_FEIL);
  if ((await prisma.scenario.count({ where: { kandidatId: rad.kandidatId } })) <= 1) throw new Error(SISTE_SCENARIO_FEIL);
  await prisma.scenario.delete({ where: { id } });
}

// Setter eller endrer krysset for en pakke i et scenario. `null` fjerner krysset.
// Navn og enhet kopieres fra pakken, så gamle kalkyler står seg om katalogen endres.
export async function settScenarioPost(
  prisma: PrismaClient,
  scenarioId: number,
  pakkeId: number,
  // Uten `uker` beholdes tiden posten har, og en ny post får pakkens standardtid.
  verdi: { mengde: number; enhetspris: number; uker?: number | null } | null
): Promise<void> {
  if (verdi) {
    if (!erTall(verdi.mengde) || verdi.mengde <= 0) throw new Error(MENGDE_FEIL);
    if (!erBelop(verdi.enhetspris)) throw new Error(ENHETSPRIS_FEIL);
    if (verdi.uker != null && (!erTall(verdi.uker) || verdi.uker < 0 || verdi.uker > 520)) throw new Error(UKER_FEIL);
  }
  if (!(await prisma.scenario.findUnique({ where: { id: scenarioId }, select: { id: true } }))) throw new Error(SCENARIO_FEIL);

  if (!verdi) {
    await prisma.scenarioPost.deleteMany({ where: { scenarioId, pakkeId } });
    return;
  }

  const pakke = await prisma.oppussingspakke.findUnique({ where: { id: pakkeId }, select: { navn: true, enhet: true, standardUker: true } });
  if (!pakke) throw new Error(PAKKE_FEIL);

  const felter = { navn: pakke.navn, enhet: pakke.enhet, mengde: verdi.mengde, enhetspris: verdi.enhetspris };
  await prisma.scenarioPost.upsert({
    where: { scenarioId_pakkeId: { scenarioId, pakkeId } },
    update: { ...felter, ...(verdi.uker !== undefined && { uker: verdi.uker }) },
    create: { scenarioId, pakkeId, ...felter, uker: verdi.uker !== undefined ? verdi.uker : pakke.standardUker },
  });
}

// ---------- Egne kostnader ----------


function validerEgenPost(navn: unknown, verdi: { belop: number; uker?: number | null }): string {
  const renset = typeof navn === "string" ? navn.trim() : "";
  if (renset.length < 1 || renset.length > 100) throw new Error(EGEN_NAVN_FEIL);
  if (!erBelop(verdi.belop)) throw new Error(ENHETSPRIS_FEIL);
  if (verdi.uker != null && (!erTall(verdi.uker) || verdi.uker < 0 || verdi.uker > 520)) throw new Error(UKER_FEIL);
  return renset;
}

// Setter, endrer eller fjerner (null) en egen kostnad i ett scenario. Navnet er nøkkelen.
export async function settEgenPost(
  prisma: PrismaClient,
  scenarioId: number,
  navn: string,
  verdi: { belop: number; uker?: number | null } | null
): Promise<void> {
  const where = { scenarioId, pakkeId: null, enhet: EGEN_ENHET, navn: typeof navn === "string" ? navn.trim() : "" };
  if (verdi === null) {
    await prisma.scenarioPost.deleteMany({ where });
    return;
  }
  const renset = validerEgenPost(navn, verdi);
  const scenario = await prisma.scenario.findUnique({ where: { id: scenarioId }, select: { id: true } });
  if (!scenario) throw new Error(SCENARIO_FEIL);

  const finnes = await prisma.scenarioPost.findFirst({ where, select: { id: true } });
  if (finnes) {
    await prisma.scenarioPost.update({
      where: { id: finnes.id },
      data: { enhetspris: verdi.belop, ...(verdi.uker !== undefined && { uker: verdi.uker }) },
    });
  } else {
    await prisma.scenarioPost.create({
      data: { scenarioId, pakkeId: null, navn: renset, enhet: EGEN_ENHET, mengde: 1, enhetspris: verdi.belop, uker: verdi.uker ?? null },
    });
  }
}

// Legger en ny egen kostnad inn i alle scenariene til kandidaten.
export async function leggTilEgenPost(
  prisma: PrismaClient,
  kandidatId: number,
  navn: string,
  verdi: { belop: number; uker?: number | null }
): Promise<void> {
  const renset = validerEgenPost(navn, verdi);
  const scenarier = await prisma.scenario.findMany({
    where: { kandidatId },
    select: { id: true, poster: { where: { pakkeId: null, enhet: EGEN_ENHET, navn: renset }, select: { id: true } } },
  });
  if (scenarier.length === 0) throw new Error(KANDIDAT_FEIL);
  const mangler = scenarier.filter((s) => s.poster.length === 0);
  if (mangler.length === 0) throw new Error(EGEN_FINNES_FEIL);
  await prisma.scenarioPost.createMany({
    data: mangler.map((s) => ({
      scenarioId: s.id, pakkeId: null, navn: renset, enhet: EGEN_ENHET, mengde: 1, enhetspris: verdi.belop, uker: verdi.uker ?? null,
    })),
  });
}

// Fjerner en post direkte. Trengs for poster der pakken er slettet fra katalogen.
export async function slettScenarioPost(prisma: PrismaClient, postId: number): Promise<void> {
  const { count } = await prisma.scenarioPost.deleteMany({ where: { id: postId } });
  if (count === 0) throw new Error(SCENARIO_FEIL);
}

// ---------- Kalkyle ----------

export type ScenarioVisning = {
  id: number; navn: string; strategi: Strategi;
  // Kjøpes og brukes som den er: pakkene vises ikke og teller ikke.
  utenOppussing: boolean;
  // Tiden kalkylen bruker, og om den er regnet fra pakkene eller skrevet inn.
  byggetidMnd: number; byggetidAuto: boolean; byggetidFraPakker: number;
  salgstidMnd: number; leieUnderOppussingMnd: number;
  verdiEtter: number; verdiEtterGjettet: boolean; leieMnd: number; leieGjettet: boolean;
  poster: Array<{ id: number; pakkeId: number | null; navn: string; enhet: string; mengde: number; enhetspris: number; uker: number | null }>;
  // Grunnlaget kalkylen er regnet fra; tidslinjen bruker det samme.
  input: KalkyleInput;
  kalkyle: Kalkyle; stresstest: Stresstest;
};

// Kostnadsfelt kalkylen teller som 0 når de står tomme. Et tomt felt gjør tallene for gode,
// så det skal vises som manglende. Forsikring og annet er valgfrie og er ikke med.
export const PAAKREVDE_KOSTNADSFELT = [
  "omkostninger", "fellesgjeld", "felleskostMnd", "kommunaleAvgAar", "eiendomsskattAar",
] as const;
export type Kostnadsfelt = (typeof PAAKREVDE_KOSTNADSFELT)[number];
export const KOSTNADSFELT_NAVN: Record<Kostnadsfelt, string> = {
  omkostninger: "omkostninger",
  fellesgjeld: "fellesgjeld",
  felleskostMnd: "felleskostnader",
  kommunaleAvgAar: "kommunale avgifter",
  eiendomsskattAar: "eiendomsskatt",
};

// Hvilke kostnadsfelt som må være satt, avhenger av eieformen: i borettslag og aksjelag
// ligger kommunale avgifter og eiendomsskatt i felleskostnadene, og en selveier uten sameie
// har verken fellesgjeld eller felleskostnader. Ukjent eieform behandles som selveier.
const ANDELSBOLIG = /andel|aksje|borettslag/i;

export function paakrevdeKostnadsfelt(eieform: string | null): Kostnadsfelt[] {
  return eieform && ANDELSBOLIG.test(eieform)
    ? ["omkostninger", "fellesgjeld", "felleskostMnd"]
    : ["omkostninger", "kommunaleAvgAar"];
}

export function manglendeKostnadsfelt(kandidat: Pick<KandidatRad, Kostnadsfelt | "eieform">): Kostnadsfelt[] {
  return paakrevdeKostnadsfelt(kandidat.eieform).filter((felt) => kandidat[felt] == null);
}

export function kjopesumFor(kandidat: KandidatRad): number {
  return kandidat.kjopesum ?? kandidat.prisantydning ?? 0;
}

// Løpende kostnader per år: felleskost × 12 + kommunale avgifter + eiendomsskatt + forsikring + annet.
export function lopendePerAarFor(kandidat: KandidatRad): number {
  return (
    (kandidat.felleskostMnd ?? 0) * 12 +
    (kandidat.kommunaleAvgAar ?? 0) +
    (kandidat.eiendomsskattAar ?? 0) +
    (kandidat.forsikringAar ?? 0) +
    (kandidat.annetAar ?? 0)
  );
}

export function laanbelopFor(kandidat: KandidatRad, standard: KalkyleStandard): number {
  const belaaningsgrad = kandidat.belaaningsgrad ?? standard.belaaningsgrad;
  return Math.round((kjopesumFor(kandidat) * belaaningsgrad) / 100);
}

// Tallene kortet «Kjøp og finansiering» og «Løpende kostnader» viser, regnet på samme måte som kalkylen.
export type KandidatGrunnlag = { kjopesum: number; lopendePerAar: number; laan: number };

export function tilKalkyleInput(
  kandidat: KandidatRad,
  scenario: ScenarioRad,
  standard: KalkyleStandard
): { input: KalkyleInput; verdiEtterGjettet: boolean; leieGjettet: boolean } {
  const kjopesum = kjopesumFor(kandidat);
  const laanType: LaanType = (LAAN_TYPER as readonly string[]).includes(kandidat.laanType)
    ? (kandidat.laanType as LaanType)
    : "annuitet";
  const poster = gjeldendePoster(scenario).map((p) => ({ mengde: p.mengde, enhetspris: p.enhetspris }));
  const oppussing = poster.reduce((sum, p) => sum + p.mengde * p.enhetspris, 0);

  const leieGjettet = scenario.leieMnd == null;
  const verdiEtterGjettet = scenario.verdiEtter == null;

  return {
    input: {
      kjopesum,
      omkostninger: kandidat.omkostninger ?? 0,
      fellesgjeld: kandidat.fellesgjeld ?? 0,
      lopendePerAar: lopendePerAarFor(kandidat),
      laan: {
        belop: laanbelopFor(kandidat, standard),
        rente: kandidat.rente ?? standard.rente,
        type: laanType,
        lopetidAar: kandidat.lopetidAar ?? standard.lopetidAar,
      },
      poster,
      byggetidMnd: byggetidFor(scenario),
      leieUnderOppussingMnd: scenario.utenOppussing ? 0 : scenario.leieUnderOppussingMnd ?? 0,
      // Ved salg koster boligen renter og drift også mens den ligger ute.
      ventetidMnd: somStrategi(scenario.strategi) === "salg" ? scenario.salgstidMnd : 0,
      verdiEtter: scenario.verdiEtter ?? Math.round(kjopesum + oppussing),
      leieMnd: scenario.leieMnd ?? (kandidat.braI ?? 0) * standard.leiePerM2,
      salgskostnadProsent: standard.salgskostnadProsent,
      skattProsent: standard.skattProsent,
      ledighetProsent: standard.ledighetProsent,
      vedlikeholdProsent: standard.vedlikeholdProsent,
    },
    verdiEtterGjettet,
    leieGjettet,
  };
}

function tilVisning(kandidat: KandidatRad, scenario: ScenarioRad, standard: KalkyleStandard): ScenarioVisning {
  const { input, verdiEtterGjettet, leieGjettet } = tilKalkyleInput(kandidat, scenario, standard);
  return {
    id: scenario.id,
    navn: scenario.navn,
    strategi: somStrategi(scenario.strategi),
    utenOppussing: scenario.utenOppussing,
    byggetidMnd: input.byggetidMnd,
    byggetidAuto: scenario.byggetidAuto,
    byggetidFraPakker: byggetidFraPoster(scenario.poster),
    salgstidMnd: scenario.salgstidMnd,
    leieUnderOppussingMnd: scenario.leieUnderOppussingMnd ?? 0,
    verdiEtter: input.verdiEtter,
    verdiEtterGjettet,
    leieMnd: input.leieMnd,
    leieGjettet,
    poster: scenario.poster.map((p) => ({
      id: p.id, pakkeId: p.pakkeId, navn: p.navn, enhet: p.enhet, mengde: p.mengde, enhetspris: p.enhetspris, uker: p.uker,
    })),
    input,
    kalkyle: beregnKalkyle(input),
    stresstest: beregnStresstest(input),
  };
}

const scenarioInclude = {
  scenarier: {
    orderBy: [{ rekkefolge: "asc" as const }, { id: "asc" as const }],
    include: { poster: { orderBy: { id: "asc" as const } } },
  },
};

export async function hentKandidat(
  prisma: PrismaClient,
  id: number
): Promise<{
  kandidat: KandidatRad; feltkilder: Record<string, Feltkilde>; grunnlag: KandidatGrunnlag; scenarier: ScenarioVisning[];
} | null> {
  const rad = await prisma.kandidat.findUnique({ where: { id }, include: scenarioInclude });
  if (!rad) return null;
  const standard = await hentKalkyleStandard(prisma);
  const { scenarier, ...kandidat } = rad;
  return {
    kandidat,
    feltkilder: lesFeltkilder(kandidat),
    grunnlag: {
      kjopesum: kjopesumFor(kandidat),
      lopendePerAar: lopendePerAarFor(kandidat),
      laan: laanbelopFor(kandidat, standard),
    },
    scenarier: scenarier.map((s) => tilVisning(kandidat, s, standard)),
  };
}

// Scenariet med høyest netto yield; scenarier uten yield kommer sist, ellers i rekkefølge.
// Listen fra databasen er allerede sortert på rekkefølge, og sorteringen er stabil.
function bestescenario(scenarier: ScenarioVisning[]): ScenarioVisning | null {
  const sortert = [...scenarier].sort((a, b) => {
    const ya = a.kalkyle.leie.nettoYield;
    const yb = b.kalkyle.leie.nettoYield;
    if (ya == null && yb == null) return 0;
    if (ya == null) return 1;
    if (yb == null) return -1;
    return yb - ya;
  });
  return sortert[0] ?? null;
}

export async function hentKandidatliste(
  prisma: PrismaClient,
  opts?: { status?: KandidatStatus | "alle" }
): Promise<Array<{ kandidat: KandidatRad; beste: ScenarioVisning | null }>> {
  const status = opts?.status;
  const where = status === "alle" ? {} : status ? { status } : { status: { not: "forkastet" } };
  const [rader, standard] = await Promise.all([
    prisma.kandidat.findMany({ where, include: scenarioInclude, orderBy: [{ opprettet: "desc" }, { id: "desc" }] }),
    hentKalkyleStandard(prisma),
  ]);
  return rader.map(({ scenarier, ...kandidat }) => ({
    kandidat,
    beste: bestescenario(scenarier.map((s) => tilVisning(kandidat, s, standard))),
  }));
}

// ---------- Kjøpsmåned ----------

// Måneden kjøpet er tenkt gjennomført, som åååå-mm. Null fjerner valget.
export async function settPlanlagtKjop(prisma: PrismaClient, id: number, maned: string | null): Promise<void> {
  let dato: Date | null = null;
  if (maned !== null) {
    if (typeof maned !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(maned)) throw new Error(KJOPSMANED_FEIL);
    dato = new Date(`${maned}-01T00:00:00.000Z`);
  }
  const { count } = await prisma.kandidat.updateMany({ where: { id }, data: { planlagtKjop: dato } });
  if (count === 0) throw new Error(KANDIDAT_FEIL);
}
