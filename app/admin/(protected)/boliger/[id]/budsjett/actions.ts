"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  opprettBudsjettpost,
  oppdaterBudsjettpost,
  slettBudsjettpost,
  validerBudsjettpost,
  BUDSJETTPOST_FEIL,
  type BudsjettpostInput,
} from "@/lib/budsjett";
import { oppdaterDelprosjekt, erGyldigDelprosjektStatus, DELPROSJEKT_FEIL } from "@/lib/delprosjekt";
import { MAKS_BELOP } from "@/lib/penger";

export type HandlingResultat = { ok: true } | { ok: false; feilmelding: string };

async function krevInnlogget() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");
}

function plukkPost(input: BudsjettpostInput): BudsjettpostInput {
  return { kategori: input.kategori, beskrivelse: input.beskrivelse, pris: input.pris, antall: input.antall };
}

export async function opprettBudsjettpostAction(
  input: BudsjettpostInput & { eiendomId: number; delprosjektId: number }
): Promise<HandlingResultat> {
  await krevInnlogget();

  const post = plukkPost(input);
  const feil = validerBudsjettpost(post);
  if (feil) return { ok: false, feilmelding: feil };

  if (!Number.isInteger(input.delprosjektId)) return { ok: false, feilmelding: DELPROSJEKT_FEIL };
  const delprosjekt = await prisma.delprosjekt.findUnique({ where: { id: input.delprosjektId } });
  if (!delprosjekt || delprosjekt.eiendomId !== input.eiendomId) return { ok: false, feilmelding: DELPROSJEKT_FEIL };

  try {
    await opprettBudsjettpost(prisma, { ...post, delprosjektId: input.delprosjektId });
    return { ok: true };
  } catch (err) {
    console.error("Uventet feil ved oppretting av budsjettpost:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function oppdaterBudsjettpostAction(id: number, input: BudsjettpostInput): Promise<HandlingResultat> {
  await krevInnlogget();

  const post = plukkPost(input);
  const feil = validerBudsjettpost(post);
  if (feil) return { ok: false, feilmelding: feil };

  try {
    await oppdaterBudsjettpost(prisma, id, post);
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && err.message === BUDSJETTPOST_FEIL) return { ok: false, feilmelding: BUDSJETTPOST_FEIL };
    console.error("Uventet feil ved oppdatering av budsjettpost:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function slettBudsjettpostAction(id: number): Promise<HandlingResultat> {
  await krevInnlogget();

  try {
    await slettBudsjettpost(prisma, id);
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && err.message === BUDSJETTPOST_FEIL) return { ok: false, feilmelding: BUDSJETTPOST_FEIL };
    console.error("Uventet feil ved sletting av budsjettpost:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function oppdaterDelprosjektAction(
  id: number,
  input: { navn: string; status: string; budsjett?: number | null }
): Promise<HandlingResultat> {
  await krevInnlogget();

  if (typeof input.navn !== "string" || !input.navn.trim()) return { ok: false, feilmelding: "Navn er påkrevd." };
  if (!erGyldigDelprosjektStatus(input.status)) return { ok: false, feilmelding: "Ugyldig status." };
  if (
    input.budsjett != null &&
    (!Number.isInteger(input.budsjett) || input.budsjett < 0 || input.budsjett > MAKS_BELOP)
  ) {
    return { ok: false, feilmelding: "Budsjett må være et heltall på 0 eller mer." };
  }

  try {
    await oppdaterDelprosjekt(prisma, id, { navn: input.navn, status: input.status, budsjett: input.budsjett });
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && err.message === DELPROSJEKT_FEIL) return { ok: false, feilmelding: DELPROSJEKT_FEIL };
    console.error("Uventet feil ved oppdatering av delprosjekt:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}
