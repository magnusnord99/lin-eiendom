"use server";

import { prisma } from "@/lib/prisma";
import { fullforInvitasjon, validerPassord, INVITASJON_UGYLDIG } from "@/lib/invitasjon";

// Åpen handling (ingen innlogging): tokenet i lenken er det som gir tilgang.
export async function velgPassordAction(
  token: string,
  passord: string
): Promise<{ ok: true; epost: string } | { ok: false; feilmelding: string }> {
  const feil = validerPassord(passord);
  if (feil) return { ok: false, feilmelding: feil };

  try {
    const { epost } = await fullforInvitasjon(prisma, token, passord);
    return { ok: true, epost };
  } catch (err) {
    if (err instanceof Error && err.message === INVITASJON_UGYLDIG) return { ok: false, feilmelding: INVITASJON_UGYLDIG };
    console.error("Uventet feil ved fullføring av invitasjon:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}
