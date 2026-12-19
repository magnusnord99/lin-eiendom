"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { BILDE_FEIL, TEKST_FOR_LANG, oppdaterBildemerking, tolkBildemerking } from "@/lib/dokument";

// Endrer rom, temaer og beskrivelse på et dokumentasjonsbilde.
export async function oppdaterBildeAction(
  id: number,
  input: { rom: string; temaer: string[]; beskrivelse: string }
): Promise<{ ok: true } | { ok: false; feilmelding: string }> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");
  try {
    const merking = tolkBildemerking(input);
    if (merking.rom == null) return { ok: false, feilmelding: "Velg et rom." };
    await oppdaterBildemerking(prisma, id, merking);
    return { ok: true };
  } catch (err) {
    const melding = err instanceof Error ? err.message : "";
    if ([BILDE_FEIL, TEKST_FOR_LANG, "Ugyldig tema."].includes(melding)) return { ok: false, feilmelding: melding };
    console.error("Uventet feil ved endring av bilde:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}
