"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { opprettTimeregistrering, tolkKalenderdato, validerTimeforing } from "@/lib/timeregistrering";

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
