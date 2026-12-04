"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  oppdaterForutsetninger, oppdaterEiendomPrognose, validerForutsetninger, validerEiendomPrognose,
  type Forutsetninger, type EiendomPrognoseInput,
} from "@/lib/langtidsprognose";

export type HandlingResultat = { ok: true } | { ok: false; feilmelding: string };

async function krevInnlogget() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");
}

const UVENTET = "Noe gikk galt. Prøv igjen.";

export async function lagreForutsetningerAction(raa: Forutsetninger): Promise<HandlingResultat> {
  await krevInnlogget();
  const input: Forutsetninger = { prisvekst: raa.prisvekst, leievekst: raa.leievekst, kostnadsvekst: raa.kostnadsvekst, renteendring: raa.renteendring };
  const feil = validerForutsetninger(input);
  if (feil) return { ok: false, feilmelding: feil };
  try {
    await oppdaterForutsetninger(prisma, input);
    return { ok: true };
  } catch (err) {
    console.error("Uventet feil ved lagring av forutsetninger:", err);
    return { ok: false, feilmelding: UVENTET };
  }
}

export async function lagreEiendomPrognoseAction(eiendomId: number, raa: EiendomPrognoseInput): Promise<HandlingResultat> {
  await krevInnlogget();
  const input: EiendomPrognoseInput = {
    prisvekst: raa.prisvekst ?? null, leievekst: raa.leievekst ?? null, kostnadsvekst: raa.kostnadsvekst ?? null,
    planlagtSalgDato: raa.planlagtSalgDato || null, planlagtSalgssum: raa.planlagtSalgssum ?? null,
  };
  const feil = validerEiendomPrognose(input);
  if (feil) return { ok: false, feilmelding: feil };
  if (!Number.isInteger(eiendomId) || (await prisma.bolig.findUnique({ where: { id: eiendomId }, select: { id: true } })) == null) {
    return { ok: false, feilmelding: "Fant ikke eiendommen." };
  }
  try {
    await oppdaterEiendomPrognose(prisma, eiendomId, input);
    return { ok: true };
  } catch (err) {
    console.error("Uventet feil ved lagring av prognosefelt:", err);
    return { ok: false, feilmelding: UVENTET };
  }
}
