"use server";

import { revalidatePath } from "next/cache";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  erGyldigTilgjengelighetStatus,
  validerKlStartSlutt,
  MAKS_GJENTAKELSER,
  PERIODE_OG_GJENTAKELSE_FEIL,
  validerPeriode,
  settTilgjengelighet,
  slettTilgjengelighet,
  slettTilgjengelighetIPeriode,
  TILGJENGELIGHET_EIER_FEIL,
  TILGJENGELIGHET_STRIPE_FEIL,
  TILGJENGELIGHET_ANGRE_FEIL,
  flyttTilgjengelighetKant,
  gjenopprettTilgjengelighet,
  type KantEndring,
} from "@/lib/tilgjengelighet";
import {
  opprettArbeidshendelse,
  slettArbeidshendelse,
  ARBEIDSHENDELSE_FEIL,
} from "@/lib/arbeidshendelse";

import { settOppgaveDatoer, settOppgavePause, validerOppgaveDatoer, OPPGAVE_BRUKERFEIL, OPPGAVE_FEIL, type OppgavePause } from "@/lib/oppgave";

export type HandlingResultat<T> = { ok: true; data: T } | { ok: false; feilmelding: string };

function tolkDato(verdi: unknown): Date | null {
  if (typeof verdi !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(verdi)) return null;
  const dato = new Date(`${verdi}T00:00:00.000Z`);
  return !Number.isNaN(dato.getTime()) && dato.toISOString().slice(0, 10) === verdi ? dato : null;
}

// Fjerner den innloggede brukerens markeringer fra og med `dato` til og med `tilOgMed`.
export async function fjernTilgjengelighetAction(input: { dato: string; tilOgMed?: string }): Promise<HandlingResultat<{ antall: number }>> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  const fra = tolkDato(input.dato);
  const til = input.tilOgMed === undefined ? fra : tolkDato(input.tilOgMed);
  if (!fra || !til) return { ok: false, feilmelding: "Ugyldig dato." };
  const periodeFeil = validerPeriode(fra, til);
  if (periodeFeil) return { ok: false, feilmelding: periodeFeil };

  const antall = await slettTilgjengelighetIPeriode(prisma, Number(session.user.id), fra, til);
  revalidatePath("/admin/kalender");
  return { ok: true, data: { antall } };
}

export async function settTilgjengelighetAction(input: {
  dato: string;
  status: string;
  fraKl?: string;
  tilKl?: string;
  gjentaUkerAntall?: number;
  // Siste dag når markeringen gjelder flere dager på rad.
  tilOgMed?: string;
}): Promise<HandlingResultat<null>> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  if (typeof input.dato !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.dato)) {
    return { ok: false, feilmelding: "Ugyldig dato." };
  }
  const dato = new Date(`${input.dato}T00:00:00.000Z`);
  if (Number.isNaN(dato.getTime()) || dato.toISOString().slice(0, 10) !== input.dato) {
    return { ok: false, feilmelding: "Ugyldig dato." };
  }

  if (!erGyldigTilgjengelighetStatus(input.status)) {
    return { ok: false, feilmelding: "Ugyldig status." };
  }

  const klFeil = validerKlStartSlutt(input.fraKl, input.tilKl);
  if (klFeil) {
    return { ok: false, feilmelding: klFeil };
  }

  if (input.gjentaUkerAntall !== undefined) {
    if (
      !Number.isInteger(input.gjentaUkerAntall) ||
      input.gjentaUkerAntall < 1 ||
      input.gjentaUkerAntall > MAKS_GJENTAKELSER
    ) {
      return {
        ok: false,
        feilmelding: `Antall gjentakelser må være mellom 1 og ${MAKS_GJENTAKELSER} uker.`,
      };
    }
  }

  let tilOgMed: Date | undefined;
  if (input.tilOgMed !== undefined && input.tilOgMed !== input.dato) {
    const tolket = tolkDato(input.tilOgMed);
    if (!tolket) return { ok: false, feilmelding: "Ugyldig dato." };
    const periodeFeil = validerPeriode(dato, tolket);
    if (periodeFeil) return { ok: false, feilmelding: periodeFeil };
    if ((input.gjentaUkerAntall ?? 1) > 1) return { ok: false, feilmelding: PERIODE_OG_GJENTAKELSE_FEIL };
    tilOgMed = tolket;
  }

  await settTilgjengelighet(prisma, {
    brukerId: Number(session.user.id),
    dato,
    status: input.status,
    fraKl: input.fraKl,
    tilKl: input.tilKl,
    gjentaUkerAntall: input.gjentaUkerAntall,
    tilOgMed,
  });

  revalidatePath("/admin/kalender");
  return { ok: true, data: null };
}

export async function slettTilgjengelighetAction(id: number): Promise<HandlingResultat<null>> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  try {
    await slettTilgjengelighet(prisma, id, Number(session.user.id));
    return { ok: true, data: null };
  } catch (err) {
    if (err instanceof Error && err.message === TILGJENGELIGHET_EIER_FEIL) {
      return { ok: false, feilmelding: TILGJENGELIGHET_EIER_FEIL };
    }
    console.error("Uventet feil ved sletting av tilgjengelighet:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function opprettArbeidshendelseAction(input: {
  eiendomId: number;
  tittel: string;
  beskrivelse?: string;
  dato: string;
  fraKl?: string;
  tilKl?: string;
}): Promise<HandlingResultat<null>> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  if (typeof input.dato !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.dato)) {
    return { ok: false, feilmelding: "Ugyldig dato." };
  }
  const dato = new Date(`${input.dato}T00:00:00.000Z`);
  if (Number.isNaN(dato.getTime()) || dato.toISOString().slice(0, 10) !== input.dato) {
    return { ok: false, feilmelding: "Ugyldig dato." };
  }

  if (!input.tittel || !input.tittel.trim()) {
    return { ok: false, feilmelding: "Tittel er påkrevd." };
  }

  const klFeil = validerKlStartSlutt(input.fraKl, input.tilKl);
  if (klFeil) {
    return { ok: false, feilmelding: klFeil };
  }

  if (!Number.isInteger(input.eiendomId)) {
    return { ok: false, feilmelding: "Fant ikke eiendommen." };
  }
  const eiendom = await prisma.bolig.findUnique({ where: { id: input.eiendomId } });
  if (!eiendom) {
    return { ok: false, feilmelding: "Fant ikke eiendommen." };
  }

  try {
    await opprettArbeidshendelse(prisma, {
      eiendomId: input.eiendomId,
      tittel: input.tittel,
      beskrivelse: input.beskrivelse,
      dato,
      fraKl: input.fraKl,
      tilKl: input.tilKl,
      opprettetAvBrukerId: Number(session.user.id),
    });
    revalidatePath("/admin/kalender");
    return { ok: true, data: null };
  } catch (err) {
    console.error("Uventet feil ved registrering av arbeidshendelse:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function slettArbeidshendelseAction(id: number): Promise<HandlingResultat<null>> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  try {
    await slettArbeidshendelse(prisma, id);
    return { ok: true, data: null };
  } catch (err) {
    if (err instanceof Error && err.message === ARBEIDSHENDELSE_FEIL) {
      return { ok: false, feilmelding: ARBEIDSHENDELSE_FEIL };
    }
    console.error("Uventet feil ved sletting av arbeidshendelse:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

// Setter start og ferdig på en oppgave etter at en kant er dratt i kalenderen.
// Gir de forrige datoene tilbake, så klienten kan tilby «Angre».
export async function settOppgaveDatoerAction(input: {
  id: number;
  start: string | null;
  frist: string | null;
}): Promise<HandlingResultat<{ forrige: { start: string | null; frist: string | null } }>> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  const start = input.start ?? null;
  const frist = input.frist ?? null;
  const feil = validerOppgaveDatoer(start, frist);
  if (feil) return { ok: false, feilmelding: feil };

  try {
    const forrige = await settOppgaveDatoer(prisma, input.id, { start, frist });
    // Kalenderen står også inne på oppgavesidene, så alt under /admin hentes på nytt.
    revalidatePath("/admin", "layout");
    return { ok: true, data: { forrige } };
  } catch (err) {
    if (err instanceof Error && err.message === OPPGAVE_FEIL) return { ok: false, feilmelding: OPPGAVE_FEIL };
    console.error("Uventet feil ved endring av oppgavedatoer:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

// Setter, endrer eller opphever pausen på en oppgave fra kalenderen. Gir pausen slik
// den var tilbake, så klienten kan tilby «Angre».
export async function settPauseAction(input: { id: number } & OppgavePause): Promise<HandlingResultat<{ forrige: OppgavePause }>> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  const pauset = input.pauset === true;
  const pauseFra = pauset ? (input.pauseFra ?? null) : null;
  const pauseTil = pauset ? (input.pauseTil ?? null) : null;
  if (validerOppgaveDatoer(pauseFra, null) || validerOppgaveDatoer(pauseTil, null)) return { ok: false, feilmelding: "Ugyldig dato." };

  try {
    const forrige = await settOppgavePause(prisma, input.id, { pauset, pauseFra, pauseTil });
    revalidatePath("/admin", "layout");
    return { ok: true, data: { forrige } };
  } catch (err) {
    if (err instanceof Error && OPPGAVE_BRUKERFEIL.includes(err.message)) return { ok: false, feilmelding: err.message };
    console.error("Uventet feil ved pause på oppgave:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

// Flytter start- eller sluttkanten på den innloggedes egen ledig-markering (dra i
// kalenderen). Gir tilbake det som trengs for å angre, eller null når ingenting endret seg.
export async function flyttTilgjengelighetKantAction(input: {
  kant: "start" | "slutt";
  kantDato: string;
  nyDato: string;
}): Promise<HandlingResultat<KantEndring | null>> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  if (input.kant !== "start" && input.kant !== "slutt") return { ok: false, feilmelding: "Ugyldig kant." };
  const kantDato = tolkDato(input.kantDato);
  const nyDato = tolkDato(input.nyDato);
  if (!kantDato || !nyDato) return { ok: false, feilmelding: "Ugyldig dato." };

  try {
    const endring = await flyttTilgjengelighetKant(prisma, { brukerId: Number(session.user.id), kant: input.kant, kantDato, nyDato });
    revalidatePath("/admin/kalender");
    return { ok: true, data: endring };
  } catch (err) {
    const kjent = kjentTilgjengelighetFeil(err);
    if (kjent) return { ok: false, feilmelding: kjent };
    console.error("Uventet feil ved flytting av tilgjengelighet:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

// Angrer en flytting: legger den innloggedes rader i perioden tilbake slik de var.
export async function gjenopprettTilgjengelighetAction(input: KantEndring): Promise<HandlingResultat<null>> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  const fra = tolkDato(input?.fra);
  const til = tolkDato(input?.til);
  if (!fra || !til) return { ok: false, feilmelding: "Ugyldig dato." };

  try {
    await gjenopprettTilgjengelighet(prisma, { brukerId: Number(session.user.id), fra, til, bilde: input.bilde });
    revalidatePath("/admin/kalender");
    return { ok: true, data: null };
  } catch (err) {
    const kjent = kjentTilgjengelighetFeil(err);
    if (kjent) return { ok: false, feilmelding: kjent };
    console.error("Uventet feil ved angring av tilgjengelighet:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

// Feil brukeren skal se ordrett: stripen er endret, ugyldig angring, eller en
// periode som bryter `validerPeriode`.
function kjentTilgjengelighetFeil(err: unknown): string | null {
  if (!(err instanceof Error)) return null;
  if (err.message === TILGJENGELIGHET_STRIPE_FEIL || err.message === TILGJENGELIGHET_ANGRE_FEIL) return err.message;
  if (err.message.startsWith("En periode kan være") || err.message.startsWith("Til-datoen kan ikke")) return err.message;
  return null;
}
