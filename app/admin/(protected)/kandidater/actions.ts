"use server";

import { revalidatePath } from "next/cache";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hentFinnAnnonse, type FinnHentResultat } from "@/lib/kandidat/kilder/finnHent";
import { tolkFinnHtml } from "@/lib/kandidat/kilder/finnHtml";
import { tolkFinnTekst } from "@/lib/kandidat/kilder/finnTekst";
import {
  opprettKandidat, oppdaterKandidat, oppdaterFraUtkast, settKandidatStatus, slettKandidat,
  opprettScenario, oppdaterScenario, slettScenario, settScenarioPost, slettScenarioPost, settPlanlagtKjop, settEgenPost, leggTilEgenPost,
  KANDIDAT_MELDINGER, ADRESSE_FEIL, TEKST_FEIL, KANDIDAT_FEIL,
  type KandidatUtkast, type KandidatEndring, type KandidatStatus, type ScenarioEndring,
} from "@/lib/kandidat/kandidat";
import { oppdaterDisponibelt, DISPONIBELT_FEIL } from "@/lib/innstilling";
import { gjorOmTilEiendom, ALLEREDE_EIENDOM_FEIL, MANGLER_KJOPESUM_FEIL, UGYLDIG_VALG_FEIL } from "@/lib/kandidat/tilEiendom";

export type HandlingResultat<T extends object = object> = ({ ok: true } & T) | { ok: false; feilmelding: string };

async function krevInnlogget(): Promise<number> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");
  return Number(session.user.id);
}

const MELDINGER: readonly string[] = [...KANDIDAT_MELDINGER, ALLEREDE_EIENDOM_FEIL, MANGLER_KJOPESUM_FEIL, UGYLDIG_VALG_FEIL];

function oppfrisk() {
  revalidatePath("/admin/kandidater");
  revalidatePath("/admin/kandidater/[id]", "page");
}

// Kjører en skriving og oversetter kjente feil til en melding brukeren kan lese.
async function utfor<T extends object>(hva: string, handling: () => Promise<T>): Promise<HandlingResultat<T>> {
  try {
    const resultat = await handling();
    oppfrisk();
    return { ok: true, ...resultat };
  } catch (err) {
    if (err instanceof Error && MELDINGER.includes(err.message)) return { ok: false, feilmelding: err.message };
    console.error(`Uventet feil ved ${hva}:`, err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export type FinnGrunn = Extract<FinnHentResultat, { ok: false }>["grunn"];
export type FinnResultat<T extends object = object> = ({ ok: true } & T) | { ok: false; grunn: FinnGrunn; feilmelding: string };

const HENTING_FEILET = "Fikk ikke hentet annonsen. Lim inn hele annonsen under i stedet.";
const FINN_FEILMELDING: Record<FinnGrunn, string> = {
  ugyldig_lenke: "Det ser ikke ut som en FINN-lenke.",
  ikke_funnet: "Fant ikke annonsen. Den kan være fjernet.",
  blokkert: HENTING_FEILET,
  feil: HENTING_FEILET,
};
const TOLKING_FEILET = "Fant verken adresse eller pris i teksten. Sjekk at hele annonsen ble kopiert, eller legg inn manuelt.";
const ANNEN_FINNKODE = "Den hentede annonsen har en annen FINN-kode enn kandidaten. Ingenting er endret.";
const MAKS_INNLIMT = 500_000;

const finnFeil = (grunn: FinnGrunn, feilmelding = FINN_FEILMELDING[grunn]) => ({ ok: false as const, grunn, feilmelding });

// Et utkast uten både adresse og pris regnes som mislykket.
const harInnhold = (utkast: KandidatUtkast) => utkast.fakta.adresse != null || utkast.fakta.prisantydning != null;

async function opprettFraUtkast(utkast: KandidatUtkast, brukerId: number): Promise<FinnResultat<{ id: number; fantes: boolean }>> {
  const resultat = await utfor("oppretting av kandidat fra FINN", () =>
    opprettKandidat(prisma, { utkast, kilde: "finn", brukerId: Number.isInteger(brukerId) ? brukerId : null })
  );
  return resultat.ok ? resultat : finnFeil("feil", resultat.feilmelding);
}

export async function leggTilFraFinnAction(lenke: string): Promise<FinnResultat<{ id: number; fantes: boolean }>> {
  const brukerId = await krevInnlogget();
  const hentet = await hentFinnAnnonse(typeof lenke === "string" ? lenke : "");
  if (!hentet.ok) return finnFeil(hentet.grunn);
  const utkast = tolkFinnHtml(hentet.html);
  if (!harInnhold(utkast)) return finnFeil("feil");
  // Finnkoden vi hentet etter er den som gjelder, selv om tolkeren ikke fant den i siden.
  return opprettFraUtkast({ ...utkast, finnkode: utkast.finnkode ?? hentet.finnkode }, brukerId);
}

export async function leggTilFraTekstAction(tekst: string): Promise<FinnResultat<{ id: number; fantes: boolean }>> {
  const brukerId = await krevInnlogget();
  if (typeof tekst !== "string" || tekst.trim() === "") return finnFeil("feil", TOLKING_FEILET);
  if (tekst.length > MAKS_INNLIMT) return finnFeil("feil", TEKST_FEIL);
  const utkast = tolkFinnTekst(tekst);
  if (!harInnhold(utkast)) return finnFeil("feil", TOLKING_FEILET);
  return opprettFraUtkast(utkast, brukerId);
}

export async function oppdaterFraFinnAction(id: number): Promise<FinnResultat<{ endret: string[] }>> {
  await krevInnlogget();
  const rad = await prisma.kandidat.findUnique({ where: { id }, select: { finnkode: true } });
  if (!rad) return finnFeil("feil", KANDIDAT_FEIL);
  if (!rad.finnkode) return finnFeil("ugyldig_lenke");
  const hentet = await hentFinnAnnonse(rad.finnkode);
  if (!hentet.ok) return finnFeil(hentet.grunn);
  const utkast = tolkFinnHtml(hentet.html);
  if (!harInnhold(utkast)) return finnFeil("feil");
  // FINN kan sende oss til en annen annonse; da skal ikke kandidaten overskrives med den.
  if (utkast.finnkode != null && utkast.finnkode !== rad.finnkode) return finnFeil("feil", ANNEN_FINNKODE);
  const resultat = await utfor("oppdatering fra FINN", () => oppdaterFraUtkast(prisma, id, utkast));
  return resultat.ok ? resultat : finnFeil("feil", resultat.feilmelding);
}

const tom = async (handling: Promise<void>) => {
  await handling;
  return {};
};

export async function opprettManuellKandidatAction(adresse: string): Promise<HandlingResultat<{ id: number }>> {
  const brukerId = await krevInnlogget();
  const renset = typeof adresse === "string" ? adresse.trim() : "";
  if (renset.length < 1 || renset.length > 200) return { ok: false, feilmelding: ADRESSE_FEIL };
  return utfor("oppretting av kandidat", async () => {
    const { id } = await opprettKandidat(prisma, {
      utkast: { finnkode: null, fakta: { adresse: renset }, mangler: [] },
      kilde: "manuell",
      brukerId: Number.isInteger(brukerId) ? brukerId : null,
    });
    return { id };
  });
}

export async function oppdaterKandidatAction(id: number, endring: KandidatEndring): Promise<HandlingResultat> {
  await krevInnlogget();
  return utfor("oppdatering av kandidat", () => tom(oppdaterKandidat(prisma, id, endring)));
}

export async function settStatusAction(id: number, status: KandidatStatus): Promise<HandlingResultat> {
  await krevInnlogget();
  return utfor("endring av status", () => tom(settKandidatStatus(prisma, id, status)));
}

export async function slettKandidatAction(id: number): Promise<HandlingResultat> {
  await krevInnlogget();
  return utfor("sletting av kandidat", () => tom(slettKandidat(prisma, id)));
}

export async function opprettScenarioAction(
  kandidatId: number,
  navn: string,
  kopierFraId?: number
): Promise<HandlingResultat<{ id: number }>> {
  await krevInnlogget();
  return utfor("oppretting av scenario", () => opprettScenario(prisma, kandidatId, navn, kopierFraId));
}

export async function oppdaterScenarioAction(id: number, endring: ScenarioEndring): Promise<HandlingResultat> {
  await krevInnlogget();
  const renset: ScenarioEndring = {
    navn: endring.navn, strategi: endring.strategi, byggetidMnd: endring.byggetidMnd, salgstidMnd: endring.salgstidMnd,
    verdiEtter: endring.verdiEtter, leieMnd: endring.leieMnd, leieUnderOppussingMnd: endring.leieUnderOppussingMnd,
    utenOppussing: endring.utenOppussing,
  };
  return utfor("oppdatering av scenario", () => tom(oppdaterScenario(prisma, id, renset)));
}

// Måneden kjøpet er tenkt gjennomført (åååå-mm), eller null for neste måned.
export async function settPlanlagtKjopAction(id: number, maned: string | null): Promise<HandlingResultat> {
  await krevInnlogget();
  return utfor("lagring av kjøpsmåned", () => tom(settPlanlagtKjop(prisma, id, maned)));
}

// Penger selskapet har tilgjengelig nå. Gjelder alle kandidater.
export async function settDisponibeltAction(belop: number | null): Promise<HandlingResultat> {
  await krevInnlogget();
  try {
    await oppdaterDisponibelt(prisma, belop);
    oppfrisk();
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && err.message === DISPONIBELT_FEIL) return { ok: false, feilmelding: DISPONIBELT_FEIL };
    console.error("Uventet feil ved lagring av disponibelt beløp:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function slettScenarioAction(id: number): Promise<HandlingResultat> {
  await krevInnlogget();
  return utfor("sletting av scenario", () => tom(slettScenario(prisma, id)));
}

export async function settScenarioPostAction(
  scenarioId: number,
  pakkeId: number,
  verdi: { mengde: number; enhetspris: number; uker?: number | null } | null
): Promise<HandlingResultat> {
  await krevInnlogget();
  const renset = verdi ? { mengde: verdi.mengde, enhetspris: verdi.enhetspris, uker: verdi.uker } : null;
  return utfor("lagring av kryss", () => tom(settScenarioPost(prisma, scenarioId, pakkeId, renset)));
}

// En egen kostnad i ett scenario. Null fjerner den.
export async function settEgenPostAction(
  scenarioId: number,
  navn: string,
  verdi: { belop: number; uker?: number | null } | null
): Promise<HandlingResultat> {
  await krevInnlogget();
  const renset = verdi ? { belop: verdi.belop, uker: verdi.uker } : null;
  return utfor("lagring av egen kostnad", () => tom(settEgenPost(prisma, scenarioId, navn, renset)));
}

// Ny egen kostnad i alle scenariene til kandidaten.
export async function leggTilEgenPostAction(
  kandidatId: number,
  navn: string,
  verdi: { belop: number; uker: number | null }
): Promise<HandlingResultat> {
  await krevInnlogget();
  return utfor("ny egen kostnad", () => tom(leggTilEgenPost(prisma, kandidatId, navn, { belop: verdi.belop, uker: verdi.uker })));
}

// For poster der pakken er slettet fra katalogen og derfor ikke kan nås via pakkeId.
export async function slettScenarioPostAction(postId: number): Promise<HandlingResultat> {
  await krevInnlogget();
  return utfor("fjerning av kryss", () => tom(slettScenarioPost(prisma, postId)));
}

// Dagens dato i Oslo som åååå-mm-dd, slik OkonomiPanel gjør det.
const iDagOslo = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());

export async function gjorOmTilEiendomAction(
  kandidatId: number,
  valg: { scenarioId: number; type: "leie" | "salg" }
): Promise<HandlingResultat<{ eiendomId: number }>> {
  await krevInnlogget();
  const renset = { scenarioId: valg?.scenarioId, type: valg?.type };
  const resultat = await utfor("omgjøring til eiendom", () => gjorOmTilEiendom(prisma, kandidatId, renset, iDagOslo()));
  if (resultat.ok) {
    revalidatePath("/admin/boliger");
    revalidatePath("/admin/boliger/[id]", "page");
  }
  return resultat;
}
