"use server";

import { krevInnloggetSesjon } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  apneSamtale,
  hentSamtaleTopp,
  sendMelding,
  tilSamtaleMal,
  CHAT_BRUKERFEIL,
  SAMTALE_FEIL,
  type ApnetSamtale,
  type ChatValg,
  type MeldingVisning,
  type SamtaleTopp,
} from "@/lib/chat";
import { varsleOmNevninger, varsleTrygt } from "@/lib/varsler";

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
    const melding = await sendMelding(prisma, samtaleId, brukerId, tekst);
    await varsleTrygt("nevning", () => varsleOmNevninger(prisma, { samtaleId, tekst: melding.tekst, avsenderId: brukerId }));
    return { ok: true, melding };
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

export type ApnetChatvindu = { ok: true; brukerId: number; topp: SamtaleTopp } & ApnetSamtale;

// Åpner en samtale i et chatvindu: overskriften og de nyeste meldingene.
export async function apneChatvinduAction(valg: ChatValg): Promise<ApnetChatvindu | Feil> {
  const brukerId = await krevBrukerId();
  try {
    if (!valg || !["prosjekt", "bruker", "oppgave"].includes(valg.type)) return { ok: false, feilmelding: SAMTALE_FEIL };
    const topp = await hentSamtaleTopp(prisma, valg);
    if (!topp) return { ok: false, feilmelding: SAMTALE_FEIL };
    return { ok: true, brukerId, topp, ...(await apneSamtale(prisma, brukerId, tilSamtaleMal(valg))) };
  } catch (err) {
    return tilFeil(err, "åpning av chatvindu");
  }
}
