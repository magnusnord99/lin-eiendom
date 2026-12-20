"use server";

import { krevInnloggetSesjon } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  angreSletting,
  endreButikk,
  endreListe,
  endreVare,
  erBrukerfeil,
  flyttTilDato,
  hentHandleliste,
  leggTilVarer,
  nyButikk,
  nyListe,
  settKjopt,
  slettButikk,
  slettListe,
  slettVare,
  sorterVarer,
  type Handleliste,
  type VareValg,
} from "@/lib/handleliste";
import { dagensDatoOslo } from "../kalender/kalenderData";

// `nyId` er id-en til lista eller butikken som ble laget, når handlingen lager noe.
export type HandlelisteSvar = { ok: true; liste: Handleliste; nyId?: number } | { ok: false; feilmelding: string; liste?: Handleliste };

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
    const resultat = await endring(brukerId);
    const svar: HandlelisteSvar = { ok: true, liste: await hentHandleliste(prisma, visDato, iDag) };
    if (typeof resultat === "number") svar.nyId = resultat;
    return svar;
  } catch (err) {
    const melding = err instanceof Error ? err.message : "";
    if (!erBrukerfeil(melding)) console.error(`Uventet feil ved ${hva} i handlelisten:`, err);
    const liste = await hentHandleliste(prisma, visDato, iDag).catch(() => undefined);
    return { ok: false, feilmelding: erBrukerfeil(melding) ? melding : "Noe gikk galt. Prøv igjen.", liste };
  }
}

// Bare feltene klienten faktisk sender, følger med videre.
function rensValg(valg: unknown): VareValg {
  const ut: VareValg = {};
  if (valg && typeof valg === "object") {
    const v = valg as Record<string, unknown>;
    if ("listeId" in v) ut.listeId = v.listeId as number | null;
    if ("butikkId" in v) ut.butikkId = v.butikkId as number | null;
  }
  return ut;
}

export async function leggTilVarerAction(dato: string, tekst: string, valg?: VareValg): Promise<HandlelisteSvar> {
  return utfor(dato, "innlegging", async (brukerId) => {
    await leggTilVarer(prisma, brukerId, dato, tekst, rensValg(valg));
  });
}

export async function endreVareAction(visDato: string, id: number, tekst: string, valg?: VareValg): Promise<HandlelisteSvar> {
  return utfor(visDato, "endring", () => endreVare(prisma, id, tekst, rensValg(valg)));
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

export async function flyttTilDatoAction(dato: string, ider: number[], listeId: number | null = null): Promise<HandlelisteSvar> {
  return utfor(dato, "flytting", async () => {
    await flyttTilDato(prisma, ider, dato, listeId);
  });
}

export async function nyListeAction(dato: string): Promise<HandlelisteSvar> {
  return utfor(dato, "ny liste", () => nyListe(prisma, dato));
}

export async function endreListeAction(visDato: string, id: number, navn: string): Promise<HandlelisteSvar> {
  return utfor(visDato, "navn på liste", () => endreListe(prisma, id, navn));
}

export async function slettListeAction(visDato: string, id: number): Promise<HandlelisteSvar> {
  return utfor(visDato, "sletting av liste", () => slettListe(prisma, id));
}

export async function nyButikkAction(visDato: string, navn: string): Promise<HandlelisteSvar> {
  return utfor(visDato, "ny butikk", () => nyButikk(prisma, navn));
}

export async function endreButikkAction(visDato: string, id: number, navn: string): Promise<HandlelisteSvar> {
  return utfor(visDato, "navn på butikk", () => endreButikk(prisma, id, navn));
}

export async function slettButikkAction(visDato: string, id: number): Promise<HandlelisteSvar> {
  return utfor(visDato, "sletting av butikk", () => slettButikk(prisma, id));
}
