"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  endreTimeregistrering,
  opprettTimeregistrering,
  tolkKalenderdato,
  validerTimeforing,
  TIMEREGISTRERING_ENDRE_FEIL,
  TIMEREGISTRERING_PROSJEKT_FEIL,
} from "@/lib/timeregistrering";
import { avbrytStempling, klokkInn, klokkUt, STEMPLING_MELDINGER } from "@/lib/stempling";

export type TimeforingResultat = { ok: true; id: number } | { ok: false; feilmelding: string };

// Fører timer for den innloggede brukeren. Huset følger av delprosjektet.
export async function forTimerAction(input: {
  delprosjektId: number;
  dato: string;
  antallTimer: number;
  beskrivelse?: string;
}): Promise<TimeforingResultat> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  const beskrivelse = typeof input.beskrivelse === "string" ? input.beskrivelse.trim() : "";
  const feil = validerTimeforing({ dato: input.dato, antallTimer: input.antallTimer, beskrivelse });
  if (feil) return { ok: false, feilmelding: feil };

  if (!Number.isInteger(input.delprosjektId)) return { ok: false, feilmelding: "Velg et prosjekt." };
  const delprosjekt = await prisma.delprosjekt.findUnique({ where: { id: input.delprosjektId }, select: { id: true } });
  if (!delprosjekt) return { ok: false, feilmelding: "Fant ikke prosjektet." };

  try {
    const rad = await opprettTimeregistrering(prisma, {
      delprosjektId: delprosjekt.id,
      brukerId: Number(session.user.id),
      dato: tolkKalenderdato(input.dato)!,
      antallTimer: input.antallTimer,
      beskrivelse: beskrivelse || undefined,
    });
    return { ok: true, id: rad.id };
  } catch (err) {
    console.error("Uventet feil ved timeføring:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

// Endrer en føring den innloggede brukeren selv har gjort.
export async function endreTimerAction(
  id: number,
  input: { dato: string; antallTimer: number; beskrivelse?: string; delprosjektId?: number }
): Promise<{ ok: true } | { ok: false; feilmelding: string }> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  const beskrivelse = typeof input.beskrivelse === "string" ? input.beskrivelse.trim() : "";
  const feil = validerTimeforing({ dato: input.dato, antallTimer: input.antallTimer, beskrivelse });
  if (feil) return { ok: false, feilmelding: feil };

  try {
    await endreTimeregistrering(prisma, id, Number(session.user.id), {
      dato: tolkKalenderdato(input.dato)!,
      antallTimer: input.antallTimer,
      beskrivelse: beskrivelse || null,
      delprosjektId: input.delprosjektId,
    });
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && [TIMEREGISTRERING_ENDRE_FEIL, TIMEREGISTRERING_PROSJEKT_FEIL].includes(err.message)) {
      return { ok: false, feilmelding: err.message };
    }
    console.error("Uventet feil ved endring av timer:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export type KlokkeResultat<T> = { ok: true; data: T } | { ok: false; feilmelding: string };

async function medBruker<T>(handling: (brukerId: number) => Promise<T>): Promise<KlokkeResultat<T>> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");
  try {
    return { ok: true, data: await handling(Number(session.user.id)) };
  } catch (err) {
    if (err instanceof Error && STEMPLING_MELDINGER.includes(err.message)) return { ok: false, feilmelding: err.message };
    console.error("Uventet feil i stempleklokken:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

// Starter klokken for den innloggede brukeren på valgt prosjekt.
export async function klokkInnAction(delprosjektId: number): Promise<KlokkeResultat<null>> {
  return medBruker(async (brukerId) => {
    await klokkInn(prisma, { brukerId, delprosjektId }, new Date());
    return null;
  });
}

// Stopper klokken og fører timene. Uten `antallTimer` brukes tiden på klokken.
export async function klokkUtAction(input: {
  antallTimer?: number | null;
  beskrivelse?: string;
}): Promise<KlokkeResultat<{ id: number; antallTimer: number; dato: string }>> {
  const beskrivelse = typeof input.beskrivelse === "string" ? input.beskrivelse.trim() : "";
  if (beskrivelse.length > 500) return { ok: false, feilmelding: "Beskrivelsen er for lang." };
  const antallTimer = typeof input.antallTimer === "number" ? input.antallTimer : null;
  return medBruker((brukerId) => klokkUt(prisma, { brukerId, antallTimer, beskrivelse }, new Date()));
}

// Forkaster innstemplingen uten å føre timer.
export async function avbrytStemplingAction(): Promise<KlokkeResultat<null>> {
  return medBruker(async (brukerId) => {
    await avbrytStempling(prisma, brukerId);
    return null;
  });
}
