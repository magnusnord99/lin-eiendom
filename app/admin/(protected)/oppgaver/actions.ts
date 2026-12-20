"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  validerOppgave,
  opprettOppgave,
  oppdaterOppgave,
  settOppgaveStatus,
  slettOppgave,
  settOppgavePause,
  settOppgaveFremdrift,
  validerOppgaveDatoer,
  erGyldigOppgaveStatus,
  OPPGAVE_FEIL,
  OPPGAVE_BRUKERFEIL,
  type OppgaveInput,
} from "@/lib/oppgave";
import { medOppgavevarsler } from "@/lib/varsler";

export type HandlingResultat = { ok: true } | { ok: false; feilmelding: string };

// Gir id-en til brukeren som gjør endringen, så hen ikke får varsel om sitt eget.
async function krevInnlogget(): Promise<number | null> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");
  const id = Number(session.user.id);
  return Number.isInteger(id) ? id : null;
}

// Plukker kun de kjente feltene og sjekker at delprosjekt og ansvarlige finnes.
async function validerMotDatabase(
  eiendomId: number,
  raa: OppgaveInput
): Promise<{ ok: true; input: OppgaveInput } | { ok: false; feilmelding: string }> {
  const input: OppgaveInput = {
    tittel: raa.tittel,
    beskrivelse: raa.beskrivelse ?? null,
    delprosjektId: raa.delprosjektId ?? null,
    ansvarligIder: raa.ansvarligIder,
    estimerteTimer: raa.estimerteTimer ?? null,
    estimertKostnad: raa.estimertKostnad ?? null,
    start: raa.start || null,
    frist: raa.frist || null,
    status: raa.status,
    ...(raa.prosentFerdig === undefined ? {} : { prosentFerdig: raa.prosentFerdig }),
    // Skjemaet sender alltid pause og avhengigheter. Utelatt betyr «la stå».
    ...(raa.pauset === undefined ? {} : { pauset: raa.pauset, pauseTil: raa.pauseTil || null, pauseFra: raa.pauseFra || null }),
    ...(raa.avhengerAvIder === undefined ? {} : { avhengerAvIder: raa.avhengerAvIder }),
    ...(raa.ekstern === undefined ? {} : { ekstern: raa.ekstern, firma: raa.ekstern ? raa.firma ?? null : null }),
  };

  const feil = validerOppgave(input);
  if (feil) return { ok: false, feilmelding: feil };

  if (!Number.isInteger(eiendomId)) return { ok: false, feilmelding: "Fant ikke eiendommen." };
  const eiendom = await prisma.bolig.findUnique({ where: { id: eiendomId }, select: { id: true } });
  if (!eiendom) return { ok: false, feilmelding: "Fant ikke eiendommen." };

  if (input.delprosjektId != null) {
    const delprosjekt = await prisma.delprosjekt.findUnique({ where: { id: input.delprosjektId } });
    if (!delprosjekt || delprosjekt.eiendomId !== eiendomId) {
      return { ok: false, feilmelding: "Delprosjektet finnes ikke på denne eiendommen." };
    }
  }

  const unike = [...new Set(input.ansvarligIder)];
  if (unike.length > 0) {
    const antall = await prisma.adminUser.count({ where: { id: { in: unike } } });
    if (antall !== unike.length) return { ok: false, feilmelding: "Ugyldig ansvarlig." };
  }

  return { ok: true, input };
}

export async function opprettOppgaveAction(eiendomId: number, raa: OppgaveInput): Promise<HandlingResultat> {
  const aktorId = await krevInnlogget();

  const validert = await validerMotDatabase(eiendomId, raa);
  if (!validert.ok) return validert;

  try {
    await medOppgavevarsler(prisma, null, aktorId, () => opprettOppgave(prisma, eiendomId, validert.input), (o) => o.id);
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && OPPGAVE_BRUKERFEIL.includes(err.message)) return { ok: false, feilmelding: err.message };
    console.error("Uventet feil ved oppretting av oppgave:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

async function tilhorerEiendom(id: number, eiendomId: number): Promise<boolean> {
  if (!Number.isInteger(id)) return false;
  const oppgave = await prisma.oppgave.findUnique({ where: { id }, select: { eiendomId: true } });
  return oppgave?.eiendomId === eiendomId;
}

export async function oppdaterOppgaveAction(eiendomId: number, id: number, raa: OppgaveInput): Promise<HandlingResultat> {
  const aktorId = await krevInnlogget();

  const validert = await validerMotDatabase(eiendomId, raa);
  if (!validert.ok) return validert;
  if (!(await tilhorerEiendom(id, eiendomId))) return { ok: false, feilmelding: OPPGAVE_FEIL };

  try {
    await medOppgavevarsler(prisma, id, aktorId, () => oppdaterOppgave(prisma, id, validert.input));
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && OPPGAVE_BRUKERFEIL.includes(err.message)) return { ok: false, feilmelding: err.message };
    console.error("Uventet feil ved oppdatering av oppgave:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function settOppgaveStatusAction(eiendomId: number, id: number, status: string): Promise<HandlingResultat> {
  const aktorId = await krevInnlogget();

  if (!erGyldigOppgaveStatus(status)) return { ok: false, feilmelding: "Ugyldig status." };
  if (!(await tilhorerEiendom(id, eiendomId))) return { ok: false, feilmelding: OPPGAVE_FEIL };

  try {
    await medOppgavevarsler(prisma, id, aktorId, () => settOppgaveStatus(prisma, id, status));
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && err.message === OPPGAVE_FEIL) return { ok: false, feilmelding: OPPGAVE_FEIL };
    console.error("Uventet feil ved statusendring på oppgave:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

// Setter en oppgave på pause (med eller uten dato for når den tas opp igjen), eller tar den av pause.
export async function settOppgavePauseAction(
  eiendomId: number,
  id: number,
  pause: { pauset: boolean; pauseTil: string | null }
): Promise<HandlingResultat> {
  await krevInnlogget();

  const pauset = pause?.pauset === true;
  const pauseTil = pauset && pause.pauseTil ? pause.pauseTil : null;
  if (validerOppgaveDatoer(pauseTil, null)) return { ok: false, feilmelding: "Ugyldig dato." };
  if (!(await tilhorerEiendom(id, eiendomId))) return { ok: false, feilmelding: OPPGAVE_FEIL };

  try {
    await settOppgavePause(prisma, id, { pauset, pauseTil });
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && err.message === OPPGAVE_FEIL) return { ok: false, feilmelding: OPPGAVE_FEIL };
    console.error("Uventet feil ved pause på oppgave:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

// Oppdaterer hvor mange prosent av oppgaven som er gjort (0-100).
export async function settOppgaveFremdriftAction(eiendomId: number, id: number, prosentFerdig: number): Promise<HandlingResultat> {
  const aktorId = await krevInnlogget();

  if (!(await tilhorerEiendom(id, eiendomId))) return { ok: false, feilmelding: OPPGAVE_FEIL };

  try {
    await medOppgavevarsler(prisma, id, aktorId, () => settOppgaveFremdrift(prisma, id, prosentFerdig));
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && OPPGAVE_BRUKERFEIL.includes(err.message)) return { ok: false, feilmelding: err.message };
    console.error("Uventet feil ved oppdatering av fremdrift på oppgave:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function slettOppgaveAction(eiendomId: number, id: number): Promise<HandlingResultat> {
  await krevInnlogget();

  if (!(await tilhorerEiendom(id, eiendomId))) return { ok: false, feilmelding: OPPGAVE_FEIL };

  try {
    await slettOppgave(prisma, id);
    return { ok: true };
  } catch (err) {
    if (err instanceof Error && err.message === OPPGAVE_FEIL) return { ok: false, feilmelding: OPPGAVE_FEIL };
    console.error("Uventet feil ved sletting av oppgave:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}
