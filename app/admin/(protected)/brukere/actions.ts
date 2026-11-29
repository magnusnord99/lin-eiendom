"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  inviterBruker,
  fornyInvitasjon,
  slettInvitertBruker,
  validerInvitasjon,
  invitasjonslenke,
  normaliserEpost,
  BRUKER_FINNES,
  BRUKER_FEIL,
  BRUKER_KAN_IKKE_SLETTES,
  type Rolle,
} from "@/lib/invitasjon";
import { harBrukeligPassord } from "@/lib/password";
import { sendInvitasjonsEpost } from "@/lib/epost";

export type InvitasjonResultat =
  | { ok: true; lenke: string; epost: string; navn: string; epostSendt: boolean; utloper: string }
  | { ok: false; feilmelding: string };

// Bare eiere kan invitere og administrere brukere.
async function krevEier() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.role !== "eier") throw new Error("Ikke autorisert.");
}

function basisUrl(): string {
  return process.env.NEXTAUTH_URL ?? "http://localhost:3000";
}

export async function inviterBrukerAction(input: { navn: string; epost: string; rolle: string }): Promise<InvitasjonResultat> {
  await krevEier();

  const feil = validerInvitasjon(input);
  if (feil) return { ok: false, feilmelding: feil };

  try {
    const { token, utloper } = await inviterBruker(prisma, { navn: input.navn, epost: input.epost, rolle: input.rolle as Rolle });
    const lenke = invitasjonslenke(basisUrl(), token);
    const epost = normaliserEpost(input.epost);
    const epostSendt = await sendInvitasjonsEpost({ til: epost, navn: input.navn.trim(), lenke, utloper, erNyBruker: true });
    return { ok: true, lenke, epost, navn: input.navn.trim(), epostSendt, utloper: utloper.toISOString() };
  } catch (err) {
    if (err instanceof Error && err.message === BRUKER_FINNES) return { ok: false, feilmelding: BRUKER_FINNES };
    console.error("Uventet feil ved invitasjon:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function fornyInvitasjonAction(brukerId: number): Promise<InvitasjonResultat> {
  await krevEier();

  try {
    const bruker = Number.isInteger(brukerId) ? await prisma.adminUser.findUnique({ where: { id: brukerId } }) : null;
    if (!bruker) return { ok: false, feilmelding: BRUKER_FEIL };

    const { token, utloper, navn, epost } = await fornyInvitasjon(prisma, brukerId);
    const lenke = invitasjonslenke(basisUrl(), token);
    const epostSendt = await sendInvitasjonsEpost({ til: epost, navn, lenke, utloper, erNyBruker: !harBrukeligPassord(bruker.passord) });
    return { ok: true, lenke, epost, navn, epostSendt, utloper: utloper.toISOString() };
  } catch (err) {
    if (err instanceof Error && err.message === BRUKER_FEIL) return { ok: false, feilmelding: BRUKER_FEIL };
    console.error("Uventet feil ved ny invitasjonslenke:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function slettInvitertBrukerAction(brukerId: number): Promise<{ ok: true } | { ok: false; feilmelding: string }> {
  await krevEier();

  try {
    await slettInvitertBruker(prisma, brukerId);
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && (err.message === BRUKER_FEIL || err.message === BRUKER_KAN_IKKE_SLETTES)) {
      return { ok: false, feilmelding: err.message };
    }
    console.error("Uventet feil ved sletting av invitert bruker:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}
