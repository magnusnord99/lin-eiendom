import type { PrismaClient } from "@/app/generated/prisma/client";
import { MAKS_TIMER_PER_FORING, UGYLDIG_ANTALL_TIMER } from "./timeregistrering";

// Klokke inn og ut: timene føres mens arbeidet pågår. Når brukeren klokker ut,
// blir tiden til en vanlig timeføring, så resten av systemet ser ingen forskjell.

export const ALLEREDE_INNE_FEIL = "Du er allerede klokket inn. Klokk ut først.";
export const IKKE_INNE_FEIL = "Du er ikke klokket inn.";
export const PROSJEKT_FEIL = "Fant ikke prosjektet.";
export const FOR_LENGE_FEIL = "Du har vært klokket inn i over 24 timer. Skriv inn hvor mange timer du jobbet.";

export type AktivStempling = {
  startet: string;
  delprosjektId: number;
  delprosjektNavn: string;
  eiendomId: number;
  eiendomTittel: string;
};

// Tiden mellom inn og ut som timer, avrundet til nærmeste kvarter og minst ett kvarter.
export function timerFraKlokke(startet: Date, sluttet: Date): number {
  const kvarter = Math.round((sluttet.getTime() - startet.getTime()) / 900_000);
  return Math.max(1, kvarter) / 4;
}

// Dagen timene føres på: Oslo-datoen da brukeren klokket inn, som UTC-midnatt.
export function osloDato(tidspunkt: Date): Date {
  const iso = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(tidspunkt);
  return new Date(`${iso}T00:00:00.000Z`);
}

export async function hentAktivStempling(prisma: PrismaClient, brukerId: number): Promise<AktivStempling | null> {
  const rad = await prisma.innstempling.findUnique({
    where: { brukerId },
    select: {
      startet: true,
      delprosjektId: true,
      delprosjekt: { select: { navn: true, eiendomId: true, eiendom: { select: { tittel: true } } } },
    },
  });
  if (!rad) return null;
  return {
    startet: rad.startet.toISOString(),
    delprosjektId: rad.delprosjektId,
    delprosjektNavn: rad.delprosjekt.navn,
    eiendomId: rad.delprosjekt.eiendomId,
    eiendomTittel: rad.delprosjekt.eiendom.tittel,
  };
}

export async function klokkInn(prisma: PrismaClient, input: { brukerId: number; delprosjektId: number }, naa: Date): Promise<void> {
  if (!Number.isInteger(input.delprosjektId)) throw new Error(PROSJEKT_FEIL);
  if (!(await prisma.delprosjekt.findUnique({ where: { id: input.delprosjektId }, select: { id: true } }))) throw new Error(PROSJEKT_FEIL);
  if (await prisma.innstempling.findUnique({ where: { brukerId: input.brukerId }, select: { id: true } })) throw new Error(ALLEREDE_INNE_FEIL);
  try {
    await prisma.innstempling.create({ data: { brukerId: input.brukerId, delprosjektId: input.delprosjektId, startet: naa } });
  } catch (err) {
    // To trykk samtidig: det andre stopper på at brukeren alt har en rad.
    if (typeof err === "object" && err != null && "code" in err && err.code === "P2002") throw new Error(ALLEREDE_INNE_FEIL);
    throw err;
  }
}

// Gjør innstemplingen om til en timeføring. `antallTimer` overstyrer klokken, for
// eksempel når lunsjen skal trekkes fra eller man glemte å klokke ut.
export async function klokkUt(
  prisma: PrismaClient,
  input: { brukerId: number; antallTimer?: number | null; beskrivelse?: string | null },
  naa: Date
): Promise<{ id: number; antallTimer: number; dato: string }> {
  const aktiv = await prisma.innstempling.findUnique({ where: { brukerId: input.brukerId } });
  if (!aktiv) throw new Error(IKKE_INNE_FEIL);

  let antallTimer: number;
  if (input.antallTimer != null) {
    if (!Number.isFinite(input.antallTimer) || input.antallTimer <= 0 || input.antallTimer > MAKS_TIMER_PER_FORING) throw new Error(UGYLDIG_ANTALL_TIMER);
    antallTimer = input.antallTimer;
  } else {
    antallTimer = timerFraKlokke(aktiv.startet, naa);
    if (antallTimer > MAKS_TIMER_PER_FORING) throw new Error(FOR_LENGE_FEIL);
  }

  const dato = osloDato(aktiv.startet);
  const beskrivelse = input.beskrivelse?.trim() || null;
  return prisma.$transaction(async (tx) => {
    // Sletter bare vår egen rad: klokkes det ut to ganger samtidig, fører bare den ene timer.
    const slettet = await tx.innstempling.deleteMany({ where: { id: aktiv.id } });
    if (slettet.count === 0) throw new Error(IKKE_INNE_FEIL);
    const rad = await tx.timeregistrering.create({
      data: { delprosjektId: aktiv.delprosjektId, brukerId: input.brukerId, dato, antallTimer, beskrivelse, klokketInn: aktiv.startet, klokketUt: naa },
    });
    return { id: rad.id, antallTimer, dato: dato.toISOString().slice(0, 10) };
  });
}

// Forkaster innstemplingen uten å føre timer.
export async function avbrytStempling(prisma: PrismaClient, brukerId: number): Promise<void> {
  const slettet = await prisma.innstempling.deleteMany({ where: { brukerId } });
  if (slettet.count === 0) throw new Error(IKKE_INNE_FEIL);
}

export const STEMPLING_MELDINGER = [ALLEREDE_INNE_FEIL, IKKE_INNE_FEIL, PROSJEKT_FEIL, FOR_LENGE_FEIL, UGYLDIG_ANTALL_TIMER];
