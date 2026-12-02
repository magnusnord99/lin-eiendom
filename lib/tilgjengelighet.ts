import crypto from "node:crypto";
import type { PrismaClient, Tilgjengelighet } from "@/app/generated/prisma/client";

export const TILGJENGELIGHET_STATUSER = ["ledig", "ikke_ledig"] as const;
export type TilgjengelighetStatus = (typeof TILGJENGELIGHET_STATUSER)[number];

export function erGyldigTilgjengelighetStatus(verdi: unknown): verdi is TilgjengelighetStatus {
  return typeof verdi === "string" && (TILGJENGELIGHET_STATUSER as readonly string[]).includes(verdi);
}

export const TILGJENGELIGHET_EIER_FEIL = "Fant ikke registrering, eller du har ikke tilgang til å slette den.";

export function erGyldigKlokkeslett(verdi: unknown): verdi is string {
  return typeof verdi === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(verdi);
}

export function validerKlStartSlutt(fraKl?: string, tilKl?: string): string | null {
  if (fraKl === undefined && tilKl === undefined) {
    return null;
  }

  if (fraKl === undefined || tilKl === undefined) {
    return "Både fra- og til-klokkeslett må fylles ut.";
  }

  if (!erGyldigKlokkeslett(fraKl) || !erGyldigKlokkeslett(tilKl)) {
    return "Ugyldig klokkeslett. Bruk formatet TT:MM.";
  }

  if (fraKl >= tilKl) {
    return "Fra-klokkeslett må være før til-klokkeslett.";
  }

  return null;
}

export const MAKS_GJENTAKELSER = 26;
// Lengste sammenhengende periode som kan føres på én gang.
export const MAKS_DAGER_I_PERIODE = 92;
export const PERIODE_OG_GJENTAKELSE_FEIL = "Velg enten flere dager på rad eller ukentlig gjentakelse, ikke begge.";

// Alle datoene fra og med `fra` til og med `til` (UTC-midnatt).
export function dagerIPeriode(fra: Date, til: Date): Date[] {
  const dager: Date[] = [];
  for (let tid = fra.getTime(); tid <= til.getTime(); tid += 86_400_000) dager.push(new Date(tid));
  return dager;
}

// Norsk feilmelding, eller null når perioden er gyldig.
export function validerPeriode(fra: Date, til: Date): string | null {
  if (til.getTime() < fra.getTime()) return "Til-datoen kan ikke være før fra-datoen.";
  if (dagerIPeriode(fra, til).length > MAKS_DAGER_I_PERIODE) return `En periode kan være høyst ${MAKS_DAGER_I_PERIODE} dager.`;
  return null;
}

export async function settTilgjengelighet(
  prisma: PrismaClient,
  input: {
    brukerId: number;
    dato: Date;
    status: TilgjengelighetStatus;
    fraKl?: string;
    tilKl?: string;
    gjentaUkerAntall?: number;
    // Siste dag i en sammenhengende periode som starter på `dato`.
    tilOgMed?: Date;
  }
): Promise<Tilgjengelighet[]> {
  const antall = input.gjentaUkerAntall ?? 1;

  if (input.tilOgMed && input.tilOgMed.getTime() > input.dato.getTime()) {
    if (antall > 1) throw new Error(PERIODE_OG_GJENTAKELSE_FEIL);
    const feil = validerPeriode(input.dato, input.tilOgMed);
    if (feil) throw new Error(feil);

    // Samme felles id som ved ukentlig gjentakelse: dagene hører sammen.
    const gjentakelseId = crypto.randomUUID();
    const felt = { status: input.status, fraKl: input.fraKl ?? null, tilKl: input.tilKl ?? null, gjentakelseId };
    return prisma.$transaction(
      dagerIPeriode(input.dato, input.tilOgMed).map((dato) =>
        prisma.tilgjengelighet.upsert({
          where: { brukerId_dato: { brukerId: input.brukerId, dato } },
          create: { brukerId: input.brukerId, dato, ...felt },
          update: felt,
        })
      )
    );
  }

  if (antall <= 1) {
    const rad = await prisma.tilgjengelighet.upsert({
      where: { brukerId_dato: { brukerId: input.brukerId, dato: input.dato } },
      create: {
        brukerId: input.brukerId,
        dato: input.dato,
        status: input.status,
        fraKl: input.fraKl ?? null,
        tilKl: input.tilKl ?? null,
      },
      update: {
        status: input.status,
        // Explicit `?? null` (not just `input.fraKl`): Prisma treats `undefined` in an
        // `update` block as "leave unchanged", so omitting fraKl/tilKl here would let a
        // stale time interval from a previous registration survive under the new status.
        fraKl: input.fraKl ?? null,
        tilKl: input.tilKl ?? null,
      },
    });

    return [rad];
  }

  const gjentakelseId = crypto.randomUUID();
  const rader: Tilgjengelighet[] = [];

  for (let i = 0; i < antall; i++) {
    const dato = new Date(input.dato.getTime() + 7 * i * 86_400_000);
    const rad = await prisma.tilgjengelighet.upsert({
      where: { brukerId_dato: { brukerId: input.brukerId, dato } },
      create: {
        brukerId: input.brukerId,
        dato,
        status: input.status,
        fraKl: input.fraKl ?? null,
        tilKl: input.tilKl ?? null,
        gjentakelseId,
      },
      update: {
        status: input.status,
        // See the single-row upsert above: `?? null` is required so that leaving the
        // time fields out always clears a previous interval, instead of Prisma's
        // update-ignores-undefined behavior letting the old fraKl/tilKl survive.
        fraKl: input.fraKl ?? null,
        tilKl: input.tilKl ?? null,
        gjentakelseId,
      },
    });
    rader.push(rad);
  }

  return rader;
}

export async function hentTilgjengelighetForPeriode(
  prisma: PrismaClient,
  fraDato: Date,
  tilDato: Date
): Promise<
  Array<{
    id: number;
    brukerId: number;
    brukerNavn: string;
    dato: Date;
    status: TilgjengelighetStatus;
    fraKl: string | null;
    tilKl: string | null;
  }>
> {
  const rader = await prisma.tilgjengelighet.findMany({
    where: { dato: { gte: fraDato, lte: tilDato } },
    include: { bruker: { select: { navn: true } } },
    orderBy: [{ dato: "asc" }, { brukerId: "asc" }],
  });

  return rader.map((rad) => ({
    id: rad.id,
    brukerId: rad.brukerId,
    brukerNavn: rad.bruker.navn,
    dato: rad.dato,
    status: rad.status as TilgjengelighetStatus,
    fraKl: rad.fraKl,
    tilKl: rad.tilKl,
  }));
}

export function tellLedigePerDag(rader: Array<{ dato: string; status: string }>): Record<string, number> {
  return rader.reduce<Record<string, number>>((teller, rad) => {
    if (!(rad.dato in teller)) {
      teller[rad.dato] = 0;
    }
    if (rad.status === "ledig") {
      teller[rad.dato] += 1;
    }
    return teller;
  }, {});
}

// Fjerner brukerens egne markeringer i en periode (begge datoer med). Returnerer antall fjernet.
export async function slettTilgjengelighetIPeriode(prisma: PrismaClient, brukerId: number, fra: Date, til: Date): Promise<number> {
  const feil = validerPeriode(fra, til);
  if (feil) throw new Error(feil);
  const resultat = await prisma.tilgjengelighet.deleteMany({ where: { brukerId, dato: { gte: fra, lte: til } } });
  return resultat.count;
}

export async function slettTilgjengelighet(prisma: PrismaClient, id: number, brukerId: number): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error(TILGJENGELIGHET_EIER_FEIL);
  }

  const resultat = await prisma.tilgjengelighet.deleteMany({ where: { id, brukerId } });

  if (resultat.count === 0) {
    throw new Error(TILGJENGELIGHET_EIER_FEIL);
  }
}
