import type { PrismaClient } from "@/app/generated/prisma/client";
import { MAKS_BELOP } from "./penger";

// Oppgaver på en eiendom: ting som mangler eller skal gjøres, med én eller flere
// ansvarlige, estimat (timer og kostnad) og en frist som gjerne ligger frem i tid.

export const OPPGAVE_FEIL = "Fant ikke oppgaven.";
export const AVHENGIGHET_SELV_FEIL = "En oppgave kan ikke vente på seg selv.";
export const AVHENGIGHET_HUS_FEIL = "Oppgaven det ventes på finnes ikke på dette huset.";
export const AVHENGIGHET_RING_FEIL = "Avhengighetene går i ring: den andre oppgaven venter allerede på denne.";
// Feil brukeren kan gjøre noe med. Handlingene viser disse som de er.
export const PAUSE_REKKEFOLGE_FEIL = "Pausen må slutte etter at den starter.";
export const FREMDRIFT_FEIL = "Prosent ferdig må være et helt tall fra 0 til 100.";
export const FIRMA_FEIL = "Firmanavnet er for langt.";
export const OPPGAVE_BRUKERFEIL: readonly string[] = [OPPGAVE_FEIL, AVHENGIGHET_SELV_FEIL, AVHENGIGHET_HUS_FEIL, AVHENGIGHET_RING_FEIL, PAUSE_REKKEFOLGE_FEIL, FREMDRIFT_FEIL];

export const OPPGAVE_STATUSER = ["apen", "pagar", "ferdig"] as const;
export type OppgaveStatus = (typeof OPPGAVE_STATUSER)[number];

export const OPPGAVE_STATUS_LABELS: Record<OppgaveStatus, string> = {
  apen: "Ikke startet",
  pagar: "Pågår",
  ferdig: "Ferdig",
};

export function erGyldigOppgaveStatus(status: unknown): status is OppgaveStatus {
  return typeof status === "string" && (OPPGAVE_STATUSER as readonly string[]).includes(status);
}

export type OppgaveInput = {
  tittel: string;
  beskrivelse: string | null;
  delprosjektId: number | null;
  ansvarligIder: number[];
  estimerteTimer: number | null;
  estimertKostnad: number | null;
  // Planlagt start, åååå-mm-dd eller null. Utelatt betyr ingen start.
  start?: string | null;
  // Planlagt ferdig, åååå-mm-dd eller null
  frist: string | null;
  status: OppgaveStatus;
  // Hvor mange prosent som er gjort, 0-100. Utelatt ved endring betyr «la stå».
  prosentFerdig?: number;
  // På pause, og dagen den tas opp igjen (åååå-mm-dd, null = til noen opphever den).
  // Utelatt ved endring betyr at pausen står som den var.
  pauset?: boolean;
  pauseTil?: string | null;
  // Dagen pausen starter (null = fra begynnelsen av oppgaven).
  pauseFra?: string | null;
  // Oppgaver på samme hus som må være ferdige før denne kan starte. Erstatter hele
  // listen. Utelatt ved endring betyr at listen står som den var.
  avhengerAvIder?: number[];
  // Gjøres av et eksternt firma, og navnet på firmaet (null = ikke valgt ennå).
  // Utelatt ved endring betyr «la stå». En ekstern oppgave har ingen egne timer.
  ekstern?: boolean;
  firma?: string | null;
};

function tilDato(iso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const dato = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(dato.getTime()) && dato.toISOString().slice(0, 10) === iso ? dato : null;
}

// Norsk feilmelding, eller null når start og ferdig (åååå-mm-dd eller null) er gyldige.
export function validerOppgaveDatoer(start: string | null, frist: string | null): string | null {
  if (start != null && (typeof start !== "string" || tilDato(start) == null)) return "Ugyldig dato.";
  if (frist != null && (typeof frist !== "string" || tilDato(frist) == null)) return "Ugyldig dato.";
  if (start != null && frist != null && start > frist) return "Start kan ikke være etter ferdig.";
  return null;
}

function erGyldigProsent(verdi: unknown): verdi is number {
  return typeof verdi === "number" && Number.isInteger(verdi) && verdi >= 0 && verdi <= 100;
}

// Timene som er igjen: estimatet minus den andelen som er gjort. Null uten estimat,
// og for oppgaver et eksternt firma gjør: de tar ikke av vår tid.
export function gjenstaendeTimer(oppgave: { estimerteTimer: number | null; prosentFerdig?: number; ekstern?: boolean }): number | null {
  if (oppgave.ekstern || oppgave.estimerteTimer == null) return null;
  return (oppgave.estimerteTimer * (100 - (oppgave.prosentFerdig ?? 0))) / 100;
}

// Returnerer en norsk feilmelding, eller null når feltene er gyldige. Sjekker ikke
// at ansvarlige og delprosjekt finnes; det gjør handlingen mot databasen.
export function validerOppgave(input: OppgaveInput): string | null {
  if (typeof input.tittel !== "string" || !input.tittel.trim()) return "Oppgaven må ha en tittel.";
  if (input.tittel.trim().length > 200) return "Tittelen er for lang.";
  if (input.beskrivelse != null && (typeof input.beskrivelse !== "string" || input.beskrivelse.length > 4000)) {
    return "Beskrivelsen er for lang.";
  }
  if (input.delprosjektId != null && !Number.isInteger(input.delprosjektId)) return "Ugyldig delprosjekt.";
  if (!Array.isArray(input.ansvarligIder) || input.ansvarligIder.some((id) => !Number.isInteger(id))) {
    return "Ugyldig ansvarlig.";
  }
  if (
    input.estimerteTimer != null &&
    (typeof input.estimerteTimer !== "number" || !Number.isFinite(input.estimerteTimer) || input.estimerteTimer < 0 || input.estimerteTimer > 10_000)
  ) {
    return "Estimerte timer må være 0 eller mer.";
  }
  if (
    input.estimertKostnad != null &&
    (!Number.isInteger(input.estimertKostnad) || input.estimertKostnad < 0 || input.estimertKostnad > MAKS_BELOP)
  ) {
    return "Estimert kostnad må være et heltall på 0 eller mer.";
  }
  const datoFeil = validerOppgaveDatoer(input.start ?? null, input.frist);
  if (datoFeil) return datoFeil;
  if (!erGyldigOppgaveStatus(input.status)) return "Ugyldig status.";
  if (input.prosentFerdig !== undefined && !erGyldigProsent(input.prosentFerdig)) return FREMDRIFT_FEIL;
  if (input.pauset !== undefined && typeof input.pauset !== "boolean") return "Ugyldig pause.";
  if (input.pauseTil != null && (typeof input.pauseTil !== "string" || tilDato(input.pauseTil) == null)) return "Ugyldig dato.";
  if (input.pauseFra != null && (typeof input.pauseFra !== "string" || tilDato(input.pauseFra) == null)) return "Ugyldig dato.";
  if (input.pauseFra != null && input.pauseTil != null && input.pauseTil <= input.pauseFra) return PAUSE_REKKEFOLGE_FEIL;
  if (
    input.avhengerAvIder !== undefined &&
    (!Array.isArray(input.avhengerAvIder) || input.avhengerAvIder.some((id) => !Number.isInteger(id) || id <= 0))
  ) {
    return "Ugyldig avhengighet.";
  }
  if (input.ekstern !== undefined && typeof input.ekstern !== "boolean") return "Ugyldig valg for eksternt firma.";
  if (input.firma != null && typeof input.firma !== "string") return "Ugyldig firma.";
  if (input.firma != null && input.firma.trim().length > 100) return FIRMA_FEIL;
  return null;
}

export type OppgaveVisning = {
  id: number;
  eiendomId: number;
  eiendomTittel: string;
  tittel: string;
  beskrivelse: string | null;
  delprosjektId: number | null;
  delprosjektNavn: string | null;
  ansvarlige: Array<{ id: number; navn: string }>;
  estimerteTimer: number | null;
  estimertKostnad: number | null;
  start: Date | null;
  frist: Date | null;
  status: OppgaveStatus;
  ferdigDato: Date | null;
  pauset: boolean;
  pauseTil: Date | null;
  pauseFra: Date | null;
  prosentFerdig: number;
  ekstern: boolean;
  firma: string | null;
  // Oppgavene denne venter på, sortert på ferdigdato.
  avhengerAv: Array<{ id: number; tittel: string; status: OppgaveStatus; frist: Date | null }>;
};

const STATUS_REKKEFOLGE: Record<string, number> = { pagar: 0, apen: 1, ferdig: 2 };

// Uferdige oppgaver først (nærmeste frist øverst, uten frist til slutt), deretter
// ferdige med sist fullførte øverst.
export async function hentOppgaverForEiendom(prisma: PrismaClient, eiendomId: number): Promise<OppgaveVisning[]> {
  return hentOppgaver(prisma, eiendomId);
}

// Samme rekkefølge som over, men for alle eiendommer når `eiendomId` utelates.
export async function hentOppgaver(prisma: PrismaClient, eiendomId?: number): Promise<OppgaveVisning[]> {
  const rader = await prisma.oppgave.findMany({
    where: eiendomId != null ? { eiendomId } : undefined,
    include: {
      eiendom: { select: { tittel: true } },
      delprosjekt: { select: { navn: true } },
      ansvarlige: { include: { bruker: { select: { id: true, navn: true } } } },
      avhengerAv: { include: { avhengerAv: { select: { id: true, tittel: true, status: true, frist: true } } } },
    },
  });

  const oppgaver = rader.map((rad) => ({
    id: rad.id,
    eiendomId: rad.eiendomId,
    eiendomTittel: rad.eiendom.tittel,
    tittel: rad.tittel,
    beskrivelse: rad.beskrivelse,
    delprosjektId: rad.delprosjektId,
    delprosjektNavn: rad.delprosjekt?.navn ?? null,
    ansvarlige: rad.ansvarlige
      .map((a) => ({ id: a.bruker.id, navn: a.bruker.navn }))
      .sort((a, b) => a.navn.localeCompare(b.navn, "nb-NO")),
    estimerteTimer: rad.estimerteTimer,
    estimertKostnad: rad.estimertKostnad,
    start: rad.start,
    frist: rad.frist,
    status: (erGyldigOppgaveStatus(rad.status) ? rad.status : "apen") as OppgaveStatus,
    ferdigDato: rad.ferdigDato,
    pauset: rad.pauset,
    pauseTil: rad.pauseTil,
    pauseFra: rad.pauseFra,
    prosentFerdig: rad.prosentFerdig,
    ekstern: rad.ekstern,
    firma: rad.ekstern ? rad.firma : null,
    avhengerAv: rad.avhengerAv
      .map(({ avhengerAv: a }) => ({
        id: a.id,
        tittel: a.tittel,
        status: (erGyldigOppgaveStatus(a.status) ? a.status : "apen") as OppgaveStatus,
        frist: a.frist,
      }))
      .sort((a, b) => (a.frist?.getTime() ?? Number.POSITIVE_INFINITY) - (b.frist?.getTime() ?? Number.POSITIVE_INFINITY) || a.id - b.id),
  }));

  return oppgaver.sort((a, b) => {
    const aFerdig = a.status === "ferdig";
    const bFerdig = b.status === "ferdig";
    if (aFerdig !== bFerdig) return aFerdig ? 1 : -1;
    if (aFerdig) return (b.ferdigDato?.getTime() ?? 0) - (a.ferdigDato?.getTime() ?? 0) || b.id - a.id;
    const aFrist = a.frist?.getTime() ?? Number.POSITIVE_INFINITY;
    const bFrist = b.frist?.getTime() ?? Number.POSITIVE_INFINITY;
    return aFrist - bFrist || STATUS_REKKEFOLGE[a.status] - STATUS_REKKEFOLGE[b.status] || a.id - b.id;
  });
}

function felter(input: OppgaveInput, forrige: { status: string; ferdigDato: Date | null; ekstern: boolean } | null, naa: Date) {
  // Utelatt betyr at valget står som det var.
  const ekstern = input.ekstern ?? forrige?.ekstern ?? false;
  // ferdigDato settes når oppgaven blir ferdig, beholdes mens den er ferdig, og
  // nullstilles hvis den åpnes igjen.
  const ferdigDato =
    input.status === "ferdig" ? (forrige?.status === "ferdig" && forrige.ferdigDato ? forrige.ferdigDato : naa) : null;
  return {
    tittel: input.tittel.trim(),
    beskrivelse: input.beskrivelse?.trim() || null,
    delprosjektId: input.delprosjektId,
    // Et eksternt firma bruker ikke våre timer, så estimatet tømmes.
    estimerteTimer: ekstern ? null : input.estimerteTimer,
    estimertKostnad: input.estimertKostnad,
    ekstern,
    // Firmaet følger valget: borte når oppgaven ikke er ekstern, urørt når det ikke er nevnt.
    ...(!ekstern ? { firma: null } : input.firma === undefined ? {} : { firma: input.firma?.trim() || null }),
    start: input.start ? tilDato(input.start) : null,
    frist: input.frist ? tilDato(input.frist) : null,
    status: input.status,
    ferdigDato,
    ...(input.prosentFerdig === undefined ? {} : { prosentFerdig: input.prosentFerdig }),
    // Utelatt pause endrer ingenting. En pause som oppheves mister også datoen.
    ...(input.pauset === undefined
      ? {}
      : {
          pauset: input.pauset,
          pauseTil: input.pauset && input.pauseTil ? tilDato(input.pauseTil) : null,
          pauseFra: input.pauset && input.pauseFra ? tilDato(input.pauseFra) : null,
        }),
  };
}

type Tx = Pick<PrismaClient, "oppgave" | "oppgaveAvhengighet">;

// Sjekker at `ider` kan være det oppgaven venter på: andre oppgaver på samme hus, og
// ingen av dem venter (direkte eller gjennom andre) på oppgaven selv. Kaster en av
// AVHENGIGHET_*-feilene. `id` er null for en oppgave som ikke er opprettet ennå.
async function krevGyldigeAvhengigheter(tx: Tx, eiendomId: number, id: number | null, ider: number[]): Promise<number[]> {
  const unike = [...new Set(ider)];
  if (unike.length === 0) return unike;
  if (id != null && unike.includes(id)) throw new Error(AVHENGIGHET_SELV_FEIL);
  const funnet = await tx.oppgave.count({ where: { id: { in: unike }, eiendomId } });
  if (funnet !== unike.length) throw new Error(AVHENGIGHET_HUS_FEIL);
  if (id == null) return unike;

  // Følg kjeden bakover fra det oppgaven skal vente på. Kommer vi til oppgaven selv, går det i ring.
  const sett = new Set<number>();
  let front = unike;
  while (front.length > 0) {
    const kanter = await tx.oppgaveAvhengighet.findMany({ where: { oppgaveId: { in: front } }, select: { avhengerAvId: true } });
    front = [];
    for (const { avhengerAvId } of kanter) {
      if (avhengerAvId === id) throw new Error(AVHENGIGHET_RING_FEIL);
      if (!sett.has(avhengerAvId)) {
        sett.add(avhengerAvId);
        front.push(avhengerAvId);
      }
    }
  }
  return unike;
}

export async function opprettOppgave(
  prisma: PrismaClient,
  eiendomId: number,
  input: OppgaveInput,
  naa: Date = new Date()
): Promise<{ id: number }> {
  const avhengerAv = await krevGyldigeAvhengigheter(prisma, eiendomId, null, input.avhengerAvIder ?? []);
  return prisma.oppgave.create({
    data: {
      eiendomId,
      ...felter(input, null, naa),
      ansvarlige: { create: [...new Set(input.ansvarligIder)].map((brukerId) => ({ brukerId })) },
      avhengerAv: { create: avhengerAv.map((avhengerAvId) => ({ avhengerAvId })) },
    },
    select: { id: true },
  });
}

export async function oppdaterOppgave(
  prisma: PrismaClient,
  id: number,
  input: OppgaveInput,
  naa: Date = new Date()
): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) throw new Error(OPPGAVE_FEIL);

  await prisma.$transaction(async (tx) => {
    const forrige = await tx.oppgave.findUnique({ where: { id }, select: { status: true, ferdigDato: true, eiendomId: true, ekstern: true } });
    if (!forrige) throw new Error(OPPGAVE_FEIL);
    // Blir oppgaven ekstern, skal ingen av oss stå oppført på den i dagsplanene.
    if (input.ekstern === true && !forrige.ekstern) await tx.planlagtArbeid.deleteMany({ where: { oppgaveId: id } });

    if (input.avhengerAvIder !== undefined) {
      const avhengerAv = await krevGyldigeAvhengigheter(tx, forrige.eiendomId, id, input.avhengerAvIder);
      await tx.oppgaveAvhengighet.deleteMany({ where: { oppgaveId: id } });
      for (const avhengerAvId of avhengerAv) await tx.oppgaveAvhengighet.create({ data: { oppgaveId: id, avhengerAvId } });
    }

    await tx.oppgaveAnsvarlig.deleteMany({ where: { oppgaveId: id } });
    await tx.oppgave.update({
      where: { id },
      data: {
        ...felter(input, forrige, naa),
        ansvarlige: { create: [...new Set(input.ansvarligIder)].map((brukerId) => ({ brukerId })) },
      },
    });
  });
}

// Rask statusendring fra listen, uten å røre resten av oppgaven.
export async function settOppgaveStatus(
  prisma: PrismaClient,
  id: number,
  status: OppgaveStatus,
  naa: Date = new Date()
): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) throw new Error(OPPGAVE_FEIL);

  const forrige = await prisma.oppgave.findUnique({ where: { id }, select: { status: true, ferdigDato: true } });
  if (!forrige) throw new Error(OPPGAVE_FEIL);

  const ferdigDato = status === "ferdig" ? (forrige.status === "ferdig" && forrige.ferdigDato ? forrige.ferdigDato : naa) : null;
  await prisma.oppgave.update({ where: { id }, data: { status, ferdigDato } });
}

// Statusen skyveren gir: 0 % er ikke startet, 100 % er ferdig, alt imellom pågår.
export function statusForFremdrift(prosentFerdig: number): OppgaveStatus {
  return prosentFerdig <= 0 ? "apen" : prosentFerdig >= 100 ? "ferdig" : "pagar";
}

// Rask oppdatering av hvor mye som er gjort, uten å røre resten. Statusen følger
// prosenten: 0 % flytter oppgaven til «ikke startet», 100 % til «ferdig».
export async function settOppgaveFremdrift(prisma: PrismaClient, id: number, prosentFerdig: number, naa: Date = new Date()): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) throw new Error(OPPGAVE_FEIL);
  if (!erGyldigProsent(prosentFerdig)) throw new Error(FREMDRIFT_FEIL);
  const forrige = await prisma.oppgave.findUnique({ where: { id }, select: { status: true, ferdigDato: true } });
  if (!forrige) throw new Error(OPPGAVE_FEIL);
  const status = statusForFremdrift(prosentFerdig);
  const ferdigDato = status === "ferdig" ? (forrige.status === "ferdig" && forrige.ferdigDato ? forrige.ferdigDato : naa) : null;
  const resultat = await prisma.oppgave.updateMany({ where: { id }, data: { prosentFerdig, status, ferdigDato } });
  if (resultat.count === 0) throw new Error(OPPGAVE_FEIL);
}

export type OppgavePause = { pauset: boolean; pauseFra: string | null; pauseTil: string | null };

// Setter eller opphever pause, uten å røre resten av oppgaven. Pausen varer fra og med
// `pauseFra` (null = fra begynnelsen) til dagen før `pauseTil` (null = til noen opphever den).
// Returnerer pausen slik den var, så endringen kan angres.
export async function settOppgavePause(
  prisma: PrismaClient,
  id: number,
  pause: { pauset: boolean; pauseFra?: string | null; pauseTil: string | null }
): Promise<OppgavePause> {
  if (!Number.isInteger(id) || id <= 0) throw new Error(OPPGAVE_FEIL);
  const dato = (verdi: string | null | undefined) => {
    if (!pause.pauset || !verdi) return null;
    const d = tilDato(verdi);
    if (!d) throw new Error("Ugyldig dato.");
    return d;
  };
  const pauseFra = dato(pause.pauseFra);
  const pauseTil = dato(pause.pauseTil);
  if (pauseFra && pauseTil && pauseTil <= pauseFra) throw new Error(PAUSE_REKKEFOLGE_FEIL);
  const forrige = await prisma.oppgave.findUnique({ where: { id }, select: { pauset: true, pauseFra: true, pauseTil: true } });
  if (!forrige) throw new Error(OPPGAVE_FEIL);
  const resultat = await prisma.oppgave.updateMany({ where: { id }, data: { pauset: pause.pauset, pauseFra, pauseTil } });
  if (resultat.count === 0) throw new Error(OPPGAVE_FEIL);
  return { pauset: forrige.pauset, pauseFra: tilIso(forrige.pauseFra), pauseTil: tilIso(forrige.pauseTil) };
}

// Endrer bare start og ferdig (fra kalenderen), uten å røre resten av oppgaven.
// Returnerer datoene slik de var, så endringen kan angres.
export async function settOppgaveDatoer(
  prisma: PrismaClient,
  id: number,
  datoer: { start: string | null; frist: string | null }
): Promise<{ start: string | null; frist: string | null }> {
  if (!Number.isInteger(id) || id <= 0) throw new Error(OPPGAVE_FEIL);
  const feil = validerOppgaveDatoer(datoer.start, datoer.frist);
  if (feil) throw new Error(feil);

  return prisma.$transaction(async (tx) => {
    const forrige = await tx.oppgave.findUnique({ where: { id }, select: { start: true, frist: true } });
    if (!forrige) throw new Error(OPPGAVE_FEIL);
    await tx.oppgave.update({
      where: { id },
      data: { start: datoer.start ? tilDato(datoer.start) : null, frist: datoer.frist ? tilDato(datoer.frist) : null },
    });
    return {
      start: forrige.start?.toISOString().slice(0, 10) ?? null,
      frist: forrige.frist?.toISOString().slice(0, 10) ?? null,
    };
  });
}

export async function slettOppgave(prisma: PrismaClient, id: number): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) throw new Error(OPPGAVE_FEIL);
  const resultat = await prisma.oppgave.deleteMany({ where: { id } });
  if (resultat.count === 0) throw new Error(OPPGAVE_FEIL);
}

// Firmanavnene som er brukt på oppgaver før, til forslag i skjemaet. Alfabetisk.
export function firmaerFra(oppgaver: Array<{ firma: string | null }>): string[] {
  const navn = new Set<string>();
  for (const o of oppgaver) if (o.firma) navn.add(o.firma);
  return [...navn].sort((a, b) => a.localeCompare(b, "nb-NO"));
}

// Sum av timene som er igjen (og estimert kostnad) for oppgaver som ikke er ferdige. Oppgaver et eksternt
// firma gjør teller i antall, kostnad og forfalt, men ikke i timene. `iDag` er UTC-midnatt for
// dagens dato; en frist i dag regnes ikke som forfalt.
export function summerGjenstaaendePer(
  oppgaver: OppgaveVisning[],
  iDag: Date
): { antall: number; timer: number; kostnad: number; forfalt: number } {
  const aapne = oppgaver.filter((o) => o.status !== "ferdig");
  return {
    antall: aapne.length,
    timer: aapne.reduce((sum, o) => sum + (gjenstaendeTimer(o) ?? 0), 0),
    kostnad: aapne.reduce((sum, o) => sum + (o.estimertKostnad ?? 0), 0),
    forfalt: aapne.filter((o) => o.frist != null && o.frist.getTime() < iDag.getTime()).length,
  };
}

// Oppgaven slik tavla og lista i nettleseren får den: frist som åååå-mm-dd.
export type Forutsetning = { id: number; tittel: string; status: OppgaveStatus; frist: string | null };
export type OppgaveKort = Omit<OppgaveVisning, "start" | "frist" | "ferdigDato" | "pauseTil" | "pauseFra" | "avhengerAv"> & {
  start: string | null;
  frist: string | null;
  pauseTil: string | null;
  pauseFra: string | null;
  avhengerAv: Forutsetning[];
};

const tilIso = (dato: Date | null) => dato?.toISOString().slice(0, 10) ?? null;

export function tilOppgaveKort(oppgave: OppgaveVisning): OppgaveKort {
  const { start, frist, pauseTil, pauseFra, avhengerAv, ...resten } = oppgave;
  const kort: OppgaveKort & { ferdigDato?: Date | null } = {
    ...resten,
    start: tilIso(start),
    frist: tilIso(frist),
    pauseTil: tilIso(pauseTil),
    pauseFra: tilIso(pauseFra),
    avhengerAv: avhengerAv.map((a) => ({ ...a, frist: tilIso(a.frist) })),
  };
  delete kort.ferdigDato;
  return kort;
}

// På pause akkurat nå: merket som pauset, ikke ferdig, og dagen den tas opp igjen
// (om den er satt) er ikke kommet.
export function erPaPause(
  oppgave: { status: OppgaveStatus; pauset: boolean; pauseFra?: string | null; pauseTil: string | null },
  iDag: string
): boolean {
  return (
    oppgave.pauset &&
    oppgave.status !== "ferdig" &&
    (oppgave.pauseFra == null || oppgave.pauseFra <= iDag) &&
    (oppgave.pauseTil == null || oppgave.pauseTil > iDag)
  );
}

// Det oppgaven venter på som ikke er ferdig ennå.
export function venterPa(oppgave: { avhengerAv: Forutsetning[] }): Forutsetning[] {
  return oppgave.avhengerAv.filter((a) => a.status !== "ferdig");
}

// Hvor oppgaven står akkurat nå: ferdig, på pause, venter på andre oppgaver, eller
// klar (kan gjøres nå). Pause går foran venting.
export type OppgaveTilstand = "klar" | "venter" | "pause" | "ferdig";

export function oppgaveTilstand(
  oppgave: { status: OppgaveStatus; pauset: boolean; pauseFra?: string | null; pauseTil: string | null; avhengerAv: Forutsetning[] },
  iDag: string
): OppgaveTilstand {
  if (oppgave.status === "ferdig") return "ferdig";
  if (erPaPause(oppgave, iDag)) return "pause";
  return venterPa(oppgave).length > 0 ? "venter" : "klar";
}

// Det oppgaven venter på som er planlagt ferdig etter at oppgaven selv skal starte.
export function starterForTidlig(oppgave: { status: OppgaveStatus; start: string | null; avhengerAv: Forutsetning[] }): Forutsetning[] {
  const { start } = oppgave;
  if (oppgave.status === "ferdig" || start == null) return [];
  return venterPa(oppgave).filter((a) => a.frist != null && a.frist > start);
}

// Alt som må gjøres før oppgaven `id` kan starte: det den venter på, det de igjen
// venter på, og så videre. Bare uferdige oppgaver, i en rekkefølge de kan gjøres i.
export function maGjoresForst<T extends { id: number; status: OppgaveStatus; avhengerAv: Array<{ id: number }> }>(oppgaver: T[], id: number): T[] {
  const oppslag = new Map(oppgaver.map((o) => [o.id, o]));
  const sett = new Set<number>([id]);
  const rekkefolge: T[] = [];
  const besok = (oppgaveId: number) => {
    for (const { id: forstId } of oppslag.get(oppgaveId)?.avhengerAv ?? []) {
      if (sett.has(forstId)) continue;
      sett.add(forstId);
      const forst = oppslag.get(forstId);
      if (!forst) continue;
      besok(forstId);
      if (forst.status !== "ferdig") rekkefolge.push(forst);
    }
  };
  besok(id);
  return rekkefolge;
}

export type Fremdrift = { totalt: number; apen: number; pagar: number; ferdig: number; prosent: number };

// Fremdrift målt i antall oppgaver: andel ferdige, avrundet til hele prosent.
export function tellFremdrift(oppgaver: Array<{ status: OppgaveStatus }>): Fremdrift {
  const antall = { apen: 0, pagar: 0, ferdig: 0 };
  for (const oppgave of oppgaver) antall[oppgave.status] += 1;
  const totalt = oppgaver.length;
  return { totalt, ...antall, prosent: totalt === 0 ? 0 : Math.round((antall.ferdig / totalt) * 100) };
}

// Dagene en uferdig oppgave skal vises på i kalenderen (åååå-mm-dd, begge med).
// Med start og ferdig dekker den hele perioden. En oppgave som pågår uten ferdigdato
// vises frem til i dag, og en som pågår helt uten datoer vises på dagen i dag.
// Ferdige oppgaver og ikke påbegynte oppgaver uten datoer vises ikke.
export function oppgavePeriode(
  oppgave: { status: OppgaveStatus; start: string | null; frist: string | null },
  iDag: string
): { fra: string; til: string } | null {
  if (oppgave.status === "ferdig") return null;
  const { start, frist } = oppgave;
  if (start && frist) return { fra: start, til: frist };
  if (frist) return { fra: frist, til: frist };
  if (oppgave.status === "pagar") {
    const fra = start ?? iDag;
    return { fra, til: fra > iDag ? fra : iDag };
  }
  return start ? { fra: start, til: start } : null;
}

// Uferdige oppgaver på alle hus som kan ha en dag i kalenderen, i samme rekkefølge
// som ellers. Selve dagene regnes ut med `oppgavePeriode`.
export async function hentOppgaverForKalender(prisma: PrismaClient): Promise<OppgaveVisning[]> {
  const oppgaver = await hentOppgaver(prisma);
  return oppgaver.filter((o) => o.status !== "ferdig" && (o.start != null || o.frist != null || o.status === "pagar"));
}
