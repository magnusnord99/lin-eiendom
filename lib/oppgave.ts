import type { PrismaClient } from "@/app/generated/prisma/client";
import { MAKS_BELOP } from "./penger";

// Oppgaver på en eiendom: ting som mangler eller skal gjøres, med én eller flere
// ansvarlige, estimat (timer og kostnad) og en frist som gjerne ligger frem i tid.

export const OPPGAVE_FEIL = "Fant ikke oppgaven.";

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

function felter(input: OppgaveInput, forrige: { status: string; ferdigDato: Date | null } | null, naa: Date) {
  // ferdigDato settes når oppgaven blir ferdig, beholdes mens den er ferdig, og
  // nullstilles hvis den åpnes igjen.
  const ferdigDato =
    input.status === "ferdig" ? (forrige?.status === "ferdig" && forrige.ferdigDato ? forrige.ferdigDato : naa) : null;
  return {
    tittel: input.tittel.trim(),
    beskrivelse: input.beskrivelse?.trim() || null,
    delprosjektId: input.delprosjektId,
    estimerteTimer: input.estimerteTimer,
    estimertKostnad: input.estimertKostnad,
    start: input.start ? tilDato(input.start) : null,
    frist: input.frist ? tilDato(input.frist) : null,
    status: input.status,
    ferdigDato,
  };
}

export async function opprettOppgave(
  prisma: PrismaClient,
  eiendomId: number,
  input: OppgaveInput,
  naa: Date = new Date()
): Promise<{ id: number }> {
  return prisma.oppgave.create({
    data: {
      eiendomId,
      ...felter(input, null, naa),
      ansvarlige: { create: [...new Set(input.ansvarligIder)].map((brukerId) => ({ brukerId })) },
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
    const forrige = await tx.oppgave.findUnique({ where: { id }, select: { status: true, ferdigDato: true } });
    if (!forrige) throw new Error(OPPGAVE_FEIL);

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

// Sum av estimatene for oppgaver som ikke er ferdige. `iDag` er UTC-midnatt for
// dagens dato; en frist i dag regnes ikke som forfalt.
export function summerGjenstaaendePer(
  oppgaver: OppgaveVisning[],
  iDag: Date
): { antall: number; timer: number; kostnad: number; forfalt: number } {
  const aapne = oppgaver.filter((o) => o.status !== "ferdig");
  return {
    antall: aapne.length,
    timer: aapne.reduce((sum, o) => sum + (o.estimerteTimer ?? 0), 0),
    kostnad: aapne.reduce((sum, o) => sum + (o.estimertKostnad ?? 0), 0),
    forfalt: aapne.filter((o) => o.frist != null && o.frist.getTime() < iDag.getTime()).length,
  };
}

// Oppgaven slik tavla og lista i nettleseren får den: frist som åååå-mm-dd.
export type OppgaveKort = Omit<OppgaveVisning, "start" | "frist" | "ferdigDato"> & { start: string | null; frist: string | null };

export function tilOppgaveKort(oppgave: OppgaveVisning): OppgaveKort {
  const { start, frist, ...resten } = oppgave;
  const kort: OppgaveKort & { ferdigDato?: Date | null } = {
    ...resten,
    start: start?.toISOString().slice(0, 10) ?? null,
    frist: frist?.toISOString().slice(0, 10) ?? null,
  };
  delete kort.ferdigDato;
  return kort;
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
