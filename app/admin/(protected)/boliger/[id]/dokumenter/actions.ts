"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { KJENTE_MAPPEFEIL, endreDokument, flyttDokument, flyttMappe, opprettMappe, slettTomMappe } from "@/lib/dokumentmappe";

export type Resultat = { ok: true } | { ok: false; feilmelding: string };

async function utfor(arbeid: () => Promise<unknown>): Promise<Resultat> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");
  try {
    await arbeid();
    return { ok: true };
  } catch (err) {
    const melding = err instanceof Error ? err.message : "";
    if (KJENTE_MAPPEFEIL.includes(melding)) return { ok: false, feilmelding: melding };
    console.error("Uventet feil i dokumenter:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function opprettMappeAction(eiendomId: number, sti: string): Promise<Resultat> {
  return utfor(() => opprettMappe(prisma, eiendomId, sti));
}

export async function flyttDokumentAction(id: number, tilMappe: string): Promise<Resultat> {
  return utfor(() => flyttDokument(prisma, id, tilMappe));
}

export async function flyttMappeAction(eiendomId: number, fra: string, tilMappe: string): Promise<Resultat> {
  return utfor(() => flyttMappe(prisma, eiendomId, fra, tilMappe));
}

export async function slettTomMappeAction(eiendomId: number, sti: string): Promise<Resultat> {
  return utfor(() => slettTomMappe(prisma, eiendomId, sti));
}

export async function endreDokumentAction(id: number, input: { kategori: string; delprosjektId: number | null }): Promise<Resultat> {
  return utfor(() => endreDokument(prisma, id, input));
}
