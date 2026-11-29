"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { normaliserTabell, opprettTabell, oppdaterTabell, slettTabell, TABELL_FEIL, TABELL_KONFLIKT } from "@/lib/tabell";

export type TabellResultat = { ok: true; id: number; versjon: number } | { ok: false; feilmelding: string };

async function krevInnlogget() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");
}

export async function opprettTabellAction(eiendomId: number, innhold: unknown): Promise<TabellResultat> {
  await krevInnlogget();

  const normalisert = normaliserTabell(innhold);
  if (!normalisert.ok) return normalisert;

  if (!Number.isInteger(eiendomId)) return { ok: false, feilmelding: "Fant ikke eiendommen." };
  const eiendom = await prisma.bolig.findUnique({ where: { id: eiendomId }, select: { id: true } });
  if (!eiendom) return { ok: false, feilmelding: "Fant ikke eiendommen." };

  try {
    const { id, versjon } = await opprettTabell(prisma, eiendomId, normalisert.data);
    return { ok: true, id, versjon };
  } catch (err) {
    console.error("Uventet feil ved oppretting av liste:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function lagreTabellAction(id: number, forventetVersjon: number, innhold: unknown): Promise<TabellResultat> {
  await krevInnlogget();

  const normalisert = normaliserTabell(innhold);
  if (!normalisert.ok) return normalisert;

  try {
    const { versjon } = await oppdaterTabell(prisma, id, forventetVersjon, normalisert.data);
    return { ok: true, id, versjon };
  } catch (err) {
    if (err instanceof Error && (err.message === TABELL_FEIL || err.message === TABELL_KONFLIKT)) {
      return { ok: false, feilmelding: err.message };
    }
    console.error("Uventet feil ved lagring av liste:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function slettTabellAction(id: number): Promise<{ ok: true } | { ok: false; feilmelding: string }> {
  await krevInnlogget();

  try {
    await slettTabell(prisma, id);
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && err.message === TABELL_FEIL) return { ok: false, feilmelding: TABELL_FEIL };
    console.error("Uventet feil ved sletting av liste:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}
