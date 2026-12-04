"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  validerLaan, validerPost, opprettLaan, oppdaterLaan, slettLaan, opprettPost, oppdaterPost, slettPost,
  LAAN_FEIL, POST_FEIL, type LaanInput, type PostInput,
} from "@/lib/okonomi";

export type HandlingResultat = { ok: true } | { ok: false; feilmelding: string };

async function krevInnlogget() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");
}

async function finnesEiendom(eiendomId: number): Promise<boolean> {
  if (!Number.isInteger(eiendomId)) return false;
  return (await prisma.bolig.findUnique({ where: { id: eiendomId }, select: { id: true } })) != null;
}

// Kjører en skriving og oversetter kjente feil til en melding brukeren kan lese.
async function utfor(hva: string, handling: () => Promise<unknown>): Promise<HandlingResultat> {
  try {
    await handling();
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && (err.message === LAAN_FEIL || err.message === POST_FEIL)) return { ok: false, feilmelding: err.message };
    console.error(`Uventet feil ved ${hva}:`, err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

// Oppretter lånet når `id` er null, ellers oppdateres det.
export async function lagreLaanAction(eiendomId: number, id: number | null, raa: LaanInput): Promise<HandlingResultat> {
  await krevInnlogget();
  const input: LaanInput = {
    navn: raa.navn, belop: raa.belop, rente: raa.rente, type: raa.type,
    lopetidAar: raa.lopetidAar, startDato: raa.startDato, termingebyr: raa.termingebyr ?? 0,
  };
  const feil = validerLaan(input);
  if (feil) return { ok: false, feilmelding: feil };
  if (!(await finnesEiendom(eiendomId))) return { ok: false, feilmelding: "Fant ikke eiendommen." };
  return utfor("lagring av lån", () => (id == null ? opprettLaan(prisma, eiendomId, input) : oppdaterLaan(prisma, eiendomId, id, input)));
}

export async function slettLaanAction(eiendomId: number, id: number): Promise<HandlingResultat> {
  await krevInnlogget();
  return utfor("sletting av lån", () => slettLaan(prisma, eiendomId, id));
}

export async function lagrePostAction(eiendomId: number, id: number | null, raa: PostInput): Promise<HandlingResultat> {
  await krevInnlogget();
  const input: PostInput = {
    type: raa.type, navn: raa.navn, belop: raa.belop, per: raa.per,
    fraDato: raa.fraDato || null, tilDato: raa.tilDato || null, sikkerhet: raa.sikkerhet ?? "avtalt", notat: raa.notat ?? null,
  };
  const feil = validerPost(input);
  if (feil) return { ok: false, feilmelding: feil };
  if (!(await finnesEiendom(eiendomId))) return { ok: false, feilmelding: "Fant ikke eiendommen." };
  return utfor("lagring av post", () => (id == null ? opprettPost(prisma, eiendomId, input) : oppdaterPost(prisma, eiendomId, id, input)));
}

export async function slettPostAction(eiendomId: number, id: number): Promise<HandlingResultat> {
  await krevInnlogget();
  return utfor("sletting av post", () => slettPost(prisma, eiendomId, id));
}
