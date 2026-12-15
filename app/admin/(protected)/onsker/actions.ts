"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  validerOnske,
  opprettOnske,
  byttStemme,
  settOnskeStatus,
  slettOnske,
  ONSKE_BRUKERFEIL,
  type OnskeInput,
  type OnskeStatus,
} from "@/lib/onske";

export type HandlingResultat = { ok: true } | { ok: false; feilmelding: string };

async function krevInnlogget(): Promise<{ id: number; rolle: string }> {
  const session = await getServerSession(authOptions);
  const id = Number(session?.user?.id);
  if (!session?.user?.id || !Number.isInteger(id)) throw new Error("Ikke autorisert.");
  return { id, rolle: session.user.role };
}

async function utfor(arbeid: () => Promise<unknown>, hva: string): Promise<HandlingResultat> {
  try {
    await arbeid();
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && ONSKE_BRUKERFEIL.includes(err.message)) return { ok: false, feilmelding: err.message };
    console.error(`Uventet feil ved ${hva}:`, err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function opprettOnskeAction(raa: OnskeInput): Promise<HandlingResultat> {
  const bruker = await krevInnlogget();
  const input: OnskeInput = { tittel: raa.tittel, beskrivelse: raa.beskrivelse ?? null, type: raa.type };
  const feil = validerOnske(input);
  if (feil) return { ok: false, feilmelding: feil };
  return utfor(() => opprettOnske(prisma, bruker.id, input), "innsending av ønske");
}

export async function byttStemmeAction(id: number): Promise<HandlingResultat> {
  const bruker = await krevInnlogget();
  return utfor(() => byttStemme(prisma, id, bruker.id), "støtte til ønske");
}

// Bare eiere setter status og svarer.
export async function settOnskeStatusAction(id: number, status: OnskeStatus, svar: string | null): Promise<HandlingResultat> {
  const bruker = await krevInnlogget();
  if (bruker.rolle !== "eier") return { ok: false, feilmelding: "Bare eiere kan endre status." };
  return utfor(() => settOnskeStatus(prisma, id, { status, svar }), "statusendring på ønske");
}

export async function slettOnskeAction(id: number): Promise<HandlingResultat> {
  const bruker = await krevInnlogget();
  return utfor(() => slettOnske(prisma, id, bruker), "sletting av ønske");
}
