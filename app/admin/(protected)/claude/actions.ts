"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { opprettPersonligNokkel, slettTilgang, NOKKEL_FEIL } from "@/lib/mcp/tilgang";

async function innloggetBrukerId(): Promise<number> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");
  return Number(session.user.id);
}

// Lager en personlig nøkkel for den innloggede brukeren. Nøkkelen vises bare én gang.
export async function opprettNokkelAction(navn: string): Promise<{ ok: true; token: string } | { ok: false; feilmelding: string }> {
  const brukerId = await innloggetBrukerId();
  try {
    const { token } = await opprettPersonligNokkel(prisma, brukerId, typeof navn === "string" ? navn : "");
    return { ok: true, token };
  } catch (err) {
    return { ok: false, feilmelding: err instanceof Error && !("code" in err) ? err.message : "Noe gikk galt. Prøv igjen." };
  }
}

export async function slettTilgangAction(id: number): Promise<{ ok: true } | { ok: false; feilmelding: string }> {
  const brukerId = await innloggetBrukerId();
  try {
    await slettTilgang(prisma, id, brukerId);
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && err.message === NOKKEL_FEIL) return { ok: false, feilmelding: NOKKEL_FEIL };
    console.error("Uventet feil ved sletting av tilgang:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}
