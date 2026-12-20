"use server";

import { revalidatePath } from "next/cache";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  DAGSPLAN_BRUKERFEIL,
  DAGSPLAN_TIMER_FEIL,
  erGyldigeTimer,
  fjernFraDagsplan,
  flyttIDagsplan,
  leggTilIDagsplan,
  settDagsplanTimer,
  settDagsplanValg,
} from "@/lib/dagsplan";
import { OPPGAVE_BRUKERFEIL, settOppgaveFremdrift } from "@/lib/oppgave";
import { medOppgavevarsler } from "@/lib/varsler";

export type DagsplanResultat = { ok: true } | { ok: false; feilmelding: string };

function tolkDato(verdi: unknown): Date | null {
  if (typeof verdi !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(verdi)) return null;
  const dato = new Date(`${verdi}T00:00:00.000Z`);
  return !Number.isNaN(dato.getTime()) && dato.toISOString().slice(0, 10) === verdi ? dato : null;
}

const erId = (verdi: unknown): verdi is number => Number.isInteger(verdi) && (verdi as number) > 0;

// Alle innloggede kan planlegge for alle: planen lages gjerne av én for hele laget.
async function utfor(handling: (aktorId: number | null) => Promise<void>): Promise<DagsplanResultat> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");
  const aktorId = Number(session.user.id);
  try {
    await handling(Number.isInteger(aktorId) ? aktorId : null);
    // Planen vises også på dashbordet.
    revalidatePath("/admin", "layout");
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && (DAGSPLAN_BRUKERFEIL.includes(err.message) || OPPGAVE_BRUKERFEIL.includes(err.message))) return { ok: false, feilmelding: err.message };
    console.error("Uventet feil i dagsplanen:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function leggTilAction(input: { dato: string; oppgaveId: number; brukerId: number }): Promise<DagsplanResultat> {
  const dato = tolkDato(input?.dato);
  if (!dato) return { ok: false, feilmelding: "Ugyldig dato." };
  if (!erId(input.oppgaveId) || !erId(input.brukerId)) return { ok: false, feilmelding: "Ugyldig valg." };
  return utfor(() => leggTilIDagsplan(prisma, { dato, oppgaveId: input.oppgaveId, brukerId: input.brukerId }));
}

export async function flyttAction(input: { id: number; brukerId: number }): Promise<DagsplanResultat> {
  if (!erId(input?.id) || !erId(input.brukerId)) return { ok: false, feilmelding: "Ugyldig valg." };
  return utfor(() => flyttIDagsplan(prisma, input.id, input.brukerId));
}

export async function settValgAction(input: { id: number; gjorFerdig: boolean }): Promise<DagsplanResultat> {
  if (!erId(input?.id) || typeof input.gjorFerdig !== "boolean") return { ok: false, feilmelding: "Ugyldig valg." };
  return utfor(() => settDagsplanValg(prisma, input.id, input.gjorFerdig));
}

export async function settTimerAction(input: { id: number; timer: number }): Promise<DagsplanResultat> {
  if (!erId(input?.id)) return { ok: false, feilmelding: "Ugyldig valg." };
  if (!erGyldigeTimer(input.timer)) return { ok: false, feilmelding: DAGSPLAN_TIMER_FEIL };
  return utfor(() => settDagsplanTimer(prisma, input.id, input.timer));
}

export async function fjernAction(input: { id: number }): Promise<DagsplanResultat> {
  if (!erId(input?.id)) return { ok: false, feilmelding: "Ugyldig valg." };
  return utfor(() => fjernFraDagsplan(prisma, input.id));
}

// Hvor mye av oppgaven som er gjort, satt rett fra planen. Endrer oppgaven selv,
// med samme regel som på oppgavesiden: 0 % er ikke startet, 100 % er ferdig.
export async function settFremdriftAction(input: { oppgaveId: number; prosentFerdig: number }): Promise<DagsplanResultat> {
  if (!erId(input?.oppgaveId)) return { ok: false, feilmelding: "Ugyldig valg." };
  return utfor((aktorId) => medOppgavevarsler(prisma, input.oppgaveId, aktorId, () => settOppgaveFremdrift(prisma, input.oppgaveId, input.prosentFerdig)));
}
