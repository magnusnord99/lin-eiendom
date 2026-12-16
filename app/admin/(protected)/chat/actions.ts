"use server";

import { krevInnloggetSesjon } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apneSamtale, sendMelding, CHAT_BRUKERFEIL, type ApnetSamtale, type MeldingVisning } from "@/lib/chat";

type Feil = { ok: false; feilmelding: string };

async function krevBrukerId(): Promise<number> {
  const bruker = await krevInnloggetSesjon();
  const id = Number(bruker?.id);
  if (!bruker || !Number.isInteger(id)) throw new Error("Ikke autorisert.");
  return id;
}

function tilFeil(err: unknown, hva: string): Feil {
  if (err instanceof Error && CHAT_BRUKERFEIL.includes(err.message)) return { ok: false, feilmelding: err.message };
  console.error(`Uventet feil ved ${hva}:`, err);
  return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
}

export async function sendMeldingAction(samtaleId: number, tekst: string): Promise<{ ok: true; melding: MeldingVisning } | Feil> {
  const brukerId = await krevBrukerId();
  try {
    return { ok: true, melding: await sendMelding(prisma, samtaleId, brukerId, tekst) };
  } catch (err) {
    return tilFeil(err, "sending av melding");
  }
}

// Åpner tråden på en oppgave fra oppgaveskjemaet.
export async function apneOppgavetradAction(oppgaveId: number): Promise<({ ok: true; brukerId: number } & ApnetSamtale) | Feil> {
  const brukerId = await krevBrukerId();
  try {
    return { ok: true, brukerId, ...(await apneSamtale(prisma, brukerId, { type: "oppgave", oppgaveId })) };
  } catch (err) {
    return tilFeil(err, "åpning av oppgavetråd");
  }
}
