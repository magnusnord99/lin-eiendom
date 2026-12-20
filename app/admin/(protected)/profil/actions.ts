"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { krevInnloggetSesjon } from "@/lib/auth";
import { oppdaterNavn, byttEpost, byttPassord, PROFIL_MELDINGER } from "@/lib/profil";
import { validerPassord } from "@/lib/invitasjon";
import { oppdaterSignatur, TELEFON_FEIL, TITTEL_FEIL } from "@/lib/signatur";

export type ProfilResultat = { ok: true } | { ok: false; feilmelding: string };

// Brukeren endrer alltid bare seg selv: id-en kommer fra sesjonen, aldri fra skjemaet.
async function krevBrukerId(): Promise<number> {
  const sesjon = await krevInnloggetSesjon();
  if (!sesjon) throw new Error("Ikke autorisert.");
  return Number(sesjon.id);
}

async function utfor(hva: string, handling: () => Promise<void>): Promise<ProfilResultat> {
  try {
    await handling();
    revalidatePath("/admin", "layout");
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && [...PROFIL_MELDINGER, TITTEL_FEIL, TELEFON_FEIL].includes(err.message)) return { ok: false, feilmelding: err.message };
    console.error(`Uventet feil ved ${hva}:`, err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function oppdaterNavnAction(navn: string): Promise<ProfilResultat> {
  const id = await krevBrukerId();
  return utfor("endring av navn", () => oppdaterNavn(prisma, id, navn));
}

export async function byttEpostAction(epost: string, passord: string): Promise<ProfilResultat> {
  const id = await krevBrukerId();
  return utfor("bytte av e-post", () => byttEpost(prisma, id, epost, passord));
}

export async function byttPassordAction(gjeldende: string, nytt: string): Promise<ProfilResultat> {
  const id = await krevBrukerId();
  const feil = validerPassord(nytt);
  if (feil) return { ok: false, feilmelding: feil };
  return utfor("bytte av passord", () => byttPassord(prisma, id, gjeldende, nytt));
}

export async function oppdaterSignaturAction(tittel: string, telefon: string): Promise<ProfilResultat> {
  const id = await krevBrukerId();
  return utfor("endring av signatur", () => oppdaterSignatur(prisma, id, { tittel, telefon }));
}
