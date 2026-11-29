import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient, Prisma } from "@/app/generated/prisma/client";
import { hashPassword, harBrukeligPassord, PASSORD_IKKE_SATT } from "./password";

// Invitasjoner: en eier inviterer en person med navn og e-post. Brukeren opprettes
// med en gang (uten passord, kan ikke logge inn), og får en engangslenke der hen
// selv velger passord. Samme mekanisme brukes for å gi en bruker nytt passord.

export const INVITASJON_GYLDIG_DAGER = 7;
export const PASSORD_MIN_LENGDE = 10;

export const INVITASJON_UGYLDIG = "Lenken er ugyldig, utløpt eller allerede brukt. Be om en ny invitasjon.";
export const BRUKER_FINNES = "Det finnes allerede en bruker med denne e-postadressen.";
export const BRUKER_FEIL = "Fant ikke brukeren.";
export const BRUKER_KAN_IKKE_SLETTES = "Brukeren har registrert data eller har vært aktiv, og kan ikke slettes.";

export const ROLLER = ["eier", "bruker"] as const;
export type Rolle = (typeof ROLLER)[number];
export const ROLLE_LABELS: Record<Rolle, string> = {
  eier: "Eier (inngår i fortjenestefordelingen)",
  bruker: "Bruker (kun tilgang)",
};

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function normaliserEpost(epost: string): string {
  return epost.trim().toLowerCase();
}

export function validerInvitasjon(input: { navn: unknown; epost: unknown; rolle: unknown }): string | null {
  if (typeof input.navn !== "string" || !input.navn.trim()) return "Navn er påkrevd.";
  if (input.navn.trim().length > 100) return "Navnet er for langt.";
  if (typeof input.epost !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.epost.trim()) || input.epost.length > 200) {
    return "Ugyldig e-postadresse.";
  }
  if (typeof input.rolle !== "string" || !(ROLLER as readonly string[]).includes(input.rolle)) return "Ugyldig rolle.";
  return null;
}

export function validerPassord(passord: unknown): string | null {
  if (typeof passord !== "string" || passord.length < PASSORD_MIN_LENGDE) {
    return `Passordet må ha minst ${PASSORD_MIN_LENGDE} tegn.`;
  }
  if (passord.length > 200) return "Passordet er for langt.";
  return null;
}

async function lagInvitasjon(
  klient: Prisma.TransactionClient,
  brukerId: number,
  naa: Date
): Promise<{ token: string; utloper: Date }> {
  // Bare den nyeste lenken skal virke.
  await klient.invitasjon.deleteMany({ where: { brukerId, bruktTidspunkt: null } });

  const token = randomBytes(32).toString("base64url");
  const utloper = new Date(naa.getTime() + INVITASJON_GYLDIG_DAGER * 24 * 60 * 60 * 1000);
  await klient.invitasjon.create({ data: { brukerId, tokenHash: hashToken(token), utloper } });
  return { token, utloper };
}

// Oppretter brukeren (uten passord) og en invitasjon. Tokenet returneres kun her;
// i databasen ligger bare hashen.
export async function inviterBruker(
  prisma: PrismaClient,
  input: { navn: string; epost: string; rolle: Rolle },
  naa: Date = new Date()
): Promise<{ brukerId: number; token: string; utloper: Date }> {
  const epost = normaliserEpost(input.epost);

  return prisma.$transaction(async (tx) => {
    const eksisterende = await tx.adminUser.findUnique({ where: { brukernavn: epost } });
    if (eksisterende) throw new Error(BRUKER_FINNES);

    const bruker = await tx.adminUser.create({
      data: { brukernavn: epost, navn: input.navn.trim(), rolle: input.rolle, passord: PASSORD_IKKE_SATT },
    });
    const invitasjon = await lagInvitasjon(tx, bruker.id, naa);
    return { brukerId: bruker.id, ...invitasjon };
  });
}

// Ny lenke til en eksisterende bruker: enten fordi invitasjonen utløp, eller fordi
// brukeren trenger nytt passord. Det gamle passordet virker til det nye er satt.
export async function fornyInvitasjon(
  prisma: PrismaClient,
  brukerId: number,
  naa: Date = new Date()
): Promise<{ token: string; utloper: Date; navn: string; epost: string }> {
  if (!Number.isInteger(brukerId) || brukerId <= 0) throw new Error(BRUKER_FEIL);

  return prisma.$transaction(async (tx) => {
    const bruker = await tx.adminUser.findUnique({ where: { id: brukerId } });
    if (!bruker) throw new Error(BRUKER_FEIL);
    const invitasjon = await lagInvitasjon(tx, bruker.id, naa);
    return { ...invitasjon, navn: bruker.navn, epost: bruker.brukernavn };
  });
}

export async function hentInvitasjon(
  prisma: PrismaClient,
  token: string,
  naa: Date = new Date()
): Promise<{ navn: string; epost: string; erNyBruker: boolean } | null> {
  if (typeof token !== "string" || token.length < 20 || token.length > 200) return null;

  const invitasjon = await prisma.invitasjon.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { bruker: true },
  });
  if (!invitasjon || invitasjon.bruktTidspunkt != null || invitasjon.utloper.getTime() <= naa.getTime()) return null;

  return {
    navn: invitasjon.bruker.navn,
    epost: invitasjon.bruker.brukernavn,
    erNyBruker: !harBrukeligPassord(invitasjon.bruker.passord),
  };
}

// Setter passordet og bruker opp lenken. Lenken virker nøyaktig én gang, også om
// to forespørsler kommer samtidig.
export async function fullforInvitasjon(
  prisma: PrismaClient,
  token: string,
  passord: string,
  naa: Date = new Date()
): Promise<{ epost: string }> {
  const feil = validerPassord(passord);
  if (feil) throw new Error(feil);
  if (typeof token !== "string" || token.length < 20 || token.length > 200) throw new Error(INVITASJON_UGYLDIG);

  const hash = await hashPassword(passord);

  return prisma.$transaction(async (tx) => {
    const brukt = await tx.invitasjon.updateMany({
      where: { tokenHash: hashToken(token), bruktTidspunkt: null, utloper: { gt: naa } },
      data: { bruktTidspunkt: naa },
    });
    if (brukt.count !== 1) throw new Error(INVITASJON_UGYLDIG);

    const invitasjon = await tx.invitasjon.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } });
    const bruker = await tx.adminUser.update({ where: { id: invitasjon.brukerId }, data: { passord: hash } });
    return { epost: bruker.brukernavn };
  });
}

export type BrukerVisning = {
  id: number;
  navn: string;
  epost: string;
  rolle: string;
  status: "aktiv" | "invitert" | "utlopt";
  // Utløpstid for en ubrukt lenke, hvis det finnes en.
  lenkeUtloper: Date | null;
};

export async function hentBrukere(prisma: PrismaClient, naa: Date = new Date()): Promise<BrukerVisning[]> {
  const brukere = await prisma.adminUser.findMany({
    include: { invitasjoner: { where: { bruktTidspunkt: null }, orderBy: { utloper: "desc" }, take: 1 } },
    orderBy: { navn: "asc" },
  });

  return brukere.map((bruker) => {
    const aapen = bruker.invitasjoner[0] ?? null;
    const gyldigLenke = aapen != null && aapen.utloper.getTime() > naa.getTime();
    const aktiv = harBrukeligPassord(bruker.passord);
    return {
      id: bruker.id,
      navn: bruker.navn,
      epost: bruker.brukernavn,
      rolle: bruker.rolle,
      status: aktiv ? "aktiv" : gyldigLenke ? "invitert" : "utlopt",
      lenkeUtloper: gyldigLenke ? aapen.utloper : null,
    };
  });
}

// Sletter en invitert bruker som aldri har satt passord (f.eks. feil e-post).
// Aktive brukere og brukere med registrerte data kan ikke slettes.
export async function slettInvitertBruker(prisma: PrismaClient, brukerId: number): Promise<void> {
  if (!Number.isInteger(brukerId) || brukerId <= 0) throw new Error(BRUKER_FEIL);

  const bruker = await prisma.adminUser.findUnique({ where: { id: brukerId } });
  if (!bruker) throw new Error(BRUKER_FEIL);
  if (harBrukeligPassord(bruker.passord)) throw new Error(BRUKER_KAN_IKKE_SLETTES);

  try {
    await prisma.adminUser.delete({ where: { id: brukerId } });
  } catch {
    // Fremmednøkkel: brukeren har timer, innskudd, utlegg eller oppgaver.
    throw new Error(BRUKER_KAN_IKKE_SLETTES);
  }
}

export function invitasjonslenke(basisUrl: string, token: string): string {
  return `${basisUrl.replace(/\/+$/, "")}/admin/invitasjon/${token}`;
}
