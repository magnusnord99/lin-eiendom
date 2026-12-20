import type { PrismaClient } from "@/app/generated/prisma/client";
import { normaliserEpost, validerPassord } from "./invitasjon";
import { hashPassword, verifyPassword, harBrukeligPassord } from "./password";

// Det en innlogget bruker kan se og endre om seg selv. E-postadressen er også
// brukernavnet ved innlogging, så å bytte den krever passordet.

export const PROFIL_FEIL = "Fant ikke brukeren.";
export const NAVN_FEIL = "Navnet må være mellom 1 og 100 tegn.";
export const EPOST_FEIL = "Ugyldig e-postadresse.";
export const EPOST_OPPTATT = "E-postadressen er allerede i bruk av en annen bruker.";
export const PASSORD_FEIL = "Passordet stemmer ikke.";
export const SAMME_PASSORD_FEIL = "Det nye passordet må være et annet enn det du har.";

export const PROFIL_MELDINGER: readonly string[] = [PROFIL_FEIL, NAVN_FEIL, EPOST_FEIL, EPOST_OPPTATT, PASSORD_FEIL, SAMME_PASSORD_FEIL];

export type Profil = {
  id: number; navn: string; epost: string; rolle: string; opprettet: Date;
  // Brukerens egen postkasse i appen (delen foran @), om den finnes.
  postkasse: string | null;
};

const gyldigId = (id: number) => Number.isInteger(id) && id > 0;

export async function hentProfil(prisma: PrismaClient, brukerId: number): Promise<Profil | null> {
  if (!gyldigId(brukerId)) return null;
  const bruker = await prisma.adminUser.findUnique({
    where: { id: brukerId },
    select: { id: true, navn: true, brukernavn: true, rolle: true, opprettet: true, postkasse: { select: { adresse: true } } },
  });
  if (!bruker) return null;
  return {
    id: bruker.id, navn: bruker.navn, epost: bruker.brukernavn, rolle: bruker.rolle, opprettet: bruker.opprettet,
    postkasse: bruker.postkasse?.adresse ?? null,
  };
}

// Navnet slik det skal vises i menyen. Leses fra databasen, så et nytt navn vises med en gang.
export async function hentVisningsnavn(prisma: PrismaClient, brukerId: number): Promise<string | null> {
  if (!gyldigId(brukerId)) return null;
  const bruker = await prisma.adminUser.findUnique({ where: { id: brukerId }, select: { navn: true } });
  return bruker?.navn ?? null;
}

export async function oppdaterNavn(prisma: PrismaClient, brukerId: number, navn: string): Promise<void> {
  const renset = typeof navn === "string" ? navn.trim() : "";
  if (renset.length < 1 || renset.length > 100) throw new Error(NAVN_FEIL);
  if (!gyldigId(brukerId)) throw new Error(PROFIL_FEIL);
  const { count } = await prisma.adminUser.updateMany({ where: { id: brukerId }, data: { navn: renset } });
  if (count === 0) throw new Error(PROFIL_FEIL);
}

async function krevPassord(prisma: PrismaClient, brukerId: number, passord: string) {
  if (!gyldigId(brukerId)) throw new Error(PROFIL_FEIL);
  const bruker = await prisma.adminUser.findUnique({ where: { id: brukerId } });
  if (!bruker) throw new Error(PROFIL_FEIL);
  if (typeof passord !== "string" || !passord || !harBrukeligPassord(bruker.passord) || !(await verifyPassword(passord, bruker.passord))) {
    throw new Error(PASSORD_FEIL);
  }
  return bruker;
}

// Bytter e-postadressen, som også er brukernavnet ved innlogging.
export async function byttEpost(prisma: PrismaClient, brukerId: number, nyEpost: string, passord: string): Promise<void> {
  const epost = typeof nyEpost === "string" ? normaliserEpost(nyEpost) : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(epost) || epost.length > 200) throw new Error(EPOST_FEIL);
  const bruker = await krevPassord(prisma, brukerId, passord);
  if (bruker.brukernavn === epost) return;

  const opptatt = await prisma.adminUser.findUnique({ where: { brukernavn: epost }, select: { id: true } });
  if (opptatt) throw new Error(EPOST_OPPTATT);
  try {
    await prisma.adminUser.update({ where: { id: brukerId }, data: { brukernavn: epost } });
  } catch {
    // To samtidige bytter til samme adresse: den unike indeksen stopper den andre.
    throw new Error(EPOST_OPPTATT);
  }
}

export async function byttPassord(prisma: PrismaClient, brukerId: number, gjeldende: string, nytt: string): Promise<void> {
  const feil = validerPassord(nytt);
  if (feil) throw new Error(feil);
  await krevPassord(prisma, brukerId, gjeldende);
  if (gjeldende === nytt) throw new Error(SAMME_PASSORD_FEIL);
  // Ubrukte lenker for nytt passord skal ikke virke etter et bytte.
  await prisma.$transaction([
    prisma.adminUser.update({ where: { id: brukerId }, data: { passord: await hashPassword(nytt) } }),
    prisma.invitasjon.deleteMany({ where: { brukerId, bruktTidspunkt: null } }),
  ]);
}
