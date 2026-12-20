"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  oppdaterInnstilling, oppdaterKalkyleStandard, oppdaterKjopskriterier, hentKjopskriterier,
  INNSTILLING_FEIL, KALKYLE_FEIL, KJOPSKRITERIER_FEIL, type KalkyleStandard,
} from "@/lib/innstilling";
import { lagrePakke, slettPakke, validerPakke, PAKKE_FEIL, type PakkeInput } from "@/lib/oppussingspakke";

export type HandlingResultat<T> = { ok: true; data: T } | { ok: false; feilmelding: string };

export async function oppdaterInnstillingAction(input: {
  arbeidstimerAndelProsent: number;
  kapitalAndelProsent: number;
}): Promise<HandlingResultat<null>> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  try {
    await oppdaterInnstilling(prisma, input);
    return { ok: true, data: null };
  } catch (err) {
    if (err instanceof Error && err.message === INNSTILLING_FEIL) {
      return { ok: false, feilmelding: INNSTILLING_FEIL };
    }
    console.error("Uventet feil ved oppdatering av innstilling:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

async function krevInnlogget() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");
}

export async function lagreKalkyleStandardAction(input: KalkyleStandard): Promise<HandlingResultat<null>> {
  await krevInnlogget();

  try {
    await oppdaterKalkyleStandard(prisma, {
      rente: input.rente,
      belaaningsgrad: input.belaaningsgrad,
      lopetidAar: input.lopetidAar,
      salgskostnadProsent: input.salgskostnadProsent,
      skattProsent: input.skattProsent,
      ledighetProsent: input.ledighetProsent,
      vedlikeholdProsent: input.vedlikeholdProsent,
      leiePerM2: input.leiePerM2,
    });
    return { ok: true, data: null };
  } catch (err) {
    if (err instanceof Error && err.message === KALKYLE_FEIL) return { ok: false, feilmelding: KALKYLE_FEIL };
    console.error("Uventet feil ved lagring av kalkylestandard:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

// Tom tekst setter kriteriene tilbake til standardteksten. Gir teksten som gjelder etter lagring.
export async function lagreKjopskriterierAction(tekst: string): Promise<HandlingResultat<{ tekst: string; erStandard: boolean }>> {
  await krevInnlogget();

  try {
    await oppdaterKjopskriterier(prisma, tekst);
    return { ok: true, data: await hentKjopskriterier(prisma) };
  } catch (err) {
    if (err instanceof Error && err.message === KJOPSKRITERIER_FEIL) return { ok: false, feilmelding: KJOPSKRITERIER_FEIL };
    console.error("Uventet feil ved lagring av kjøpskriterier:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

// Oppretter pakken når `id` er null, ellers oppdateres den.
export async function lagrePakkeAction(id: number | null, raa: PakkeInput): Promise<HandlingResultat<null>> {
  await krevInnlogget();

  const input: PakkeInput = {
    navn: raa.navn,
    enhet: raa.enhet,
    enhetspris: raa.enhetspris,
    standardMengde: raa.standardMengde,
    mengdeFraAreal: raa.mengdeFraAreal,
    standardUker: raa.standardUker ?? null,
    aktiv: raa.aktiv,
  };
  const feil = validerPakke(input);
  if (feil) return { ok: false, feilmelding: feil };

  try {
    await lagrePakke(prisma, id, input);
    return { ok: true, data: null };
  } catch (err) {
    if (err instanceof Error && err.message === PAKKE_FEIL) return { ok: false, feilmelding: PAKKE_FEIL };
    console.error("Uventet feil ved lagring av pakke:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function slettPakkeAction(id: number): Promise<HandlingResultat<null>> {
  await krevInnlogget();

  try {
    await slettPakke(prisma, id);
    return { ok: true, data: null };
  } catch (err) {
    if (err instanceof Error && err.message === PAKKE_FEIL) return { ok: false, feilmelding: PAKKE_FEIL };
    console.error("Uventet feil ved sletting av pakke:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}
