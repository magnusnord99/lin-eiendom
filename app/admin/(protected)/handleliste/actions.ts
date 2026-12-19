"use server";

import { krevInnloggetSesjon } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  angreSletting,
  endreVare,
  erBrukerfeil,
  flyttTilDato,
  hentHandleliste,
  leggTilVarer,
  settKjopt,
  slettVare,
  sorterVarer,
  type Handleliste,
} from "@/lib/handleliste";
import { dagensDatoOslo } from "../kalender/kalenderData";

export type HandlelisteSvar = { ok: true; liste: Handleliste } | { ok: false; feilmelding: string; liste?: Handleliste };

async function krevBrukerId(): Promise<number> {
  const bruker = await krevInnloggetSesjon();
  const id = Number(bruker?.id);
  if (!bruker || !Number.isInteger(id)) throw new Error("Ikke autorisert.");
  return id;
}

// Gjør endringen og sender tilbake listen for dagen brukeren ser på, så alle andres
// endringer kommer med samtidig. Ved feil følger listen med når det går an.
async function utfor(visDato: string, hva: string, endring: (brukerId: number) => Promise<unknown>): Promise<HandlelisteSvar> {
  const brukerId = await krevBrukerId();
  const iDag = dagensDatoOslo();
  try {
    await endring(brukerId);
    return { ok: true, liste: await hentHandleliste(prisma, visDato, iDag) };
  } catch (err) {
    const melding = err instanceof Error ? err.message : "";
    if (!erBrukerfeil(melding)) console.error(`Uventet feil ved ${hva} i handlelisten:`, err);
    const liste = await hentHandleliste(prisma, visDato, iDag).catch(() => undefined);
    return { ok: false, feilmelding: erBrukerfeil(melding) ? melding : "Noe gikk galt. Prøv igjen.", liste };
  }
}

export async function leggTilVarerAction(dato: string, tekst: string): Promise<HandlelisteSvar> {
  return utfor(dato, "innlegging", (brukerId) => leggTilVarer(prisma, brukerId, dato, tekst));
}

export async function endreVareAction(visDato: string, id: number, tekst: string): Promise<HandlelisteSvar> {
  return utfor(visDato, "endring", () => endreVare(prisma, id, tekst));
}

export async function settKjoptAction(visDato: string, id: number, kjopt: boolean): Promise<HandlelisteSvar> {
  return utfor(visDato, "avkrysning", (brukerId) => settKjopt(prisma, brukerId, id, kjopt));
}

export async function slettVareAction(visDato: string, id: number): Promise<HandlelisteSvar> {
  return utfor(visDato, "sletting", () => slettVare(prisma, id));
}

export async function angreSlettingAction(visDato: string, id: number): Promise<HandlelisteSvar> {
  return utfor(visDato, "angring", () => angreSletting(prisma, id));
}

export async function sorterVarerAction(dato: string, ider: number[]): Promise<HandlelisteSvar> {
  return utfor(dato, "sortering", () => sorterVarer(prisma, dato, ider));
}

export async function flyttTilDatoAction(dato: string, ider: number[]): Promise<HandlelisteSvar> {
  return utfor(dato, "flytting", () => flyttTilDato(prisma, ider, dato));
}
