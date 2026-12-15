"use server";

import { revalidatePath } from "next/cache";
import { Resend } from "resend";
import { prisma } from "@/lib/prisma";
import {
  erMappe, flyttTrad, hentVedleggPaaNytt, opprettEgenPostkasse, opprettPostkasse, settUlest,
  POSTKASSE_BRUKER_HAR, POSTKASSE_FEIL, POSTKASSE_OPPTATT, POSTKASSE_RESERVERT, POSTKASSE_UGYLDIG_ADRESSE, TRAD_FEIL,
} from "@/lib/innboks/postkasse";
import { lagVedleggLagring } from "@/lib/innboks/resend";
import { innloggetBrukerId } from "./felles";

export type Resultat = { ok: true } | { ok: false; feilmelding: string };

const KJENTE_FEIL = [POSTKASSE_RESERVERT, POSTKASSE_BRUKER_HAR, POSTKASSE_FEIL, POSTKASSE_OPPTATT, POSTKASSE_UGYLDIG_ADRESSE, TRAD_FEIL];

async function utfor(handling: (brukerId: number) => Promise<void>): Promise<Resultat> {
  const brukerId = await innloggetBrukerId();
  if (brukerId == null) throw new Error("Ikke autorisert.");

  try {
    await handling(brukerId);
    revalidatePath("/admin", "layout");
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && KJENTE_FEIL.includes(err.message)) return { ok: false, feilmelding: err.message };
    console.error("Uventet feil i e-post:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function flyttTradAction(tradId: number, mappe: string): Promise<Resultat> {
  if (!erMappe(mappe)) return { ok: false, feilmelding: "Ugyldig mappe." };
  return utfor((brukerId) => flyttTrad(prisma, brukerId, tradId, mappe));
}

export async function settUlestAction(tradId: number, ulest: boolean): Promise<Resultat> {
  return utfor((brukerId) => settUlest(prisma, brukerId, tradId, ulest === true));
}

export async function opprettPostkasseAction(input: {
  adresse: string;
  navn: string;
  brukerId: number | null;
}): Promise<Resultat> {
  const brukerId = input.brukerId == null ? null : Number(input.brukerId);
  if (brukerId != null && !Number.isInteger(brukerId)) return { ok: false, feilmelding: POSTKASSE_FEIL };
  return utfor(() => opprettPostkasse(prisma, { adresse: String(input.adresse), navn: String(input.navn), brukerId }));
}

// Postkassen opprettes alltid for den som er logget inn, aldri for en id fra klienten.
export async function opprettEgenPostkasseAction(adresse: string): Promise<Resultat> {
  return utfor((brukerId) => opprettEgenPostkasse(prisma, brukerId, String(adresse)));
}

export async function hentVedleggPaaNyttAction(vedleggId: number): Promise<Resultat> {
  const apiNokkel = process.env.RESEND_API_KEY;
  if (!apiNokkel) return { ok: false, feilmelding: "E-posttjenesten er ikke satt opp." };

  let hentet = false;
  const resultat = await utfor(async (brukerId) => {
    hentet = await hentVedleggPaaNytt(prisma, brukerId, vedleggId, lagVedleggLagring(new Resend(apiNokkel)));
  });
  if (resultat.ok && !hentet) return { ok: false, feilmelding: "Vedlegget kunne ikke hentes." };
  return resultat;
}
