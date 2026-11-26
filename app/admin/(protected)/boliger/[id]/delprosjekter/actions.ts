"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { opprettDelprosjekt } from "@/lib/delprosjekt";
import type { Timeregistrering, Utgift } from "@/app/generated/prisma/client";
import {
  opprettTimeregistrering,
  slettTimeregistrering,
  TIMEREGISTRERING_EIER_FEIL,
} from "@/lib/timeregistrering";
import { opprettUtgift, oppdaterUtgift, slettUtgift, UTGIFT_FEIL } from "@/lib/utgift";
import { erGyldigBelop } from "@/lib/penger";

export async function opprettDelprosjektAction(input: { eiendomId: number; navn: string; beskrivelse?: string; budsjett?: number }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");
  if (!input.navn.trim()) throw new Error("Navn er påkrevd.");
  if (input.budsjett !== undefined && input.budsjett < 0) throw new Error("Budsjett kan ikke være negativt.");
  return opprettDelprosjekt(prisma, input);
}

export type HandlingResultat<T> = { ok: true; data: T } | { ok: false; feilmelding: string };

export async function registrerTimerAction(input: {
  eiendomId: number;
  delprosjektId: number;
  dato: string;
  antallTimer: number;
  beskrivelse?: string;
}): Promise<HandlingResultat<Timeregistrering>> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  if (typeof input.dato !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.dato)) {
    return { ok: false, feilmelding: "Ugyldig dato." };
  }
  const dato = new Date(`${input.dato}T00:00:00.000Z`);
  if (Number.isNaN(dato.getTime()) || dato.toISOString().slice(0, 10) !== input.dato) {
    return { ok: false, feilmelding: "Ugyldig dato." };
  }

  if (!Number.isFinite(input.antallTimer) || input.antallTimer <= 0 || input.antallTimer > 24) {
    return { ok: false, feilmelding: "Antall timer må være mer enn 0 og høyst 24." };
  }

  if (!Number.isInteger(input.delprosjektId)) {
    return { ok: false, feilmelding: "Delprosjektet finnes ikke på denne eiendommen." };
  }

  const delprosjekt = await prisma.delprosjekt.findUnique({ where: { id: input.delprosjektId } });
  if (!delprosjekt || delprosjekt.eiendomId !== input.eiendomId) {
    return { ok: false, feilmelding: "Delprosjektet finnes ikke på denne eiendommen." };
  }

  const data = await opprettTimeregistrering(prisma, {
    delprosjektId: input.delprosjektId,
    brukerId: Number(session.user.id),
    dato,
    antallTimer: input.antallTimer,
    beskrivelse: input.beskrivelse,
  });
  return { ok: true, data };
}

export async function slettTimeregistreringAction(id: number): Promise<HandlingResultat<null>> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  try {
    await slettTimeregistrering(prisma, id, Number(session.user.id));
    return { ok: true, data: null };
  } catch (err) {
    if (err instanceof Error && err.message === TIMEREGISTRERING_EIER_FEIL) {
      return { ok: false, feilmelding: TIMEREGISTRERING_EIER_FEIL };
    }
    console.error("Uventet feil ved sletting av timeregistrering:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

type UtgiftInput = {
  eiendomId: number;
  delprosjektId?: number;
  dato: string;
  kategori: string;
  beskrivelse?: string;
  leverandor?: string;
  belop: number;
  betaltAvBrukerId?: number;
};

// Felles validering for registrering og endring av en utgift.
async function validerUtgift(input: UtgiftInput): Promise<{ ok: true; dato: Date } | { ok: false; feilmelding: string }> {
  if (typeof input.dato !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.dato)) {
    return { ok: false, feilmelding: "Ugyldig dato." };
  }
  const dato = new Date(`${input.dato}T00:00:00.000Z`);
  if (Number.isNaN(dato.getTime()) || dato.toISOString().slice(0, 10) !== input.dato) {
    return { ok: false, feilmelding: "Ugyldig dato." };
  }

  if (!erGyldigBelop(input.belop)) {
    return { ok: false, feilmelding: "Beløp må være større enn 0, med høyst to desimaler." };
  }

  if (!input.kategori || !input.kategori.trim()) {
    return { ok: false, feilmelding: "Kategori er påkrevd." };
  }

  if (input.delprosjektId !== undefined) {
    if (!Number.isInteger(input.delprosjektId)) {
      return { ok: false, feilmelding: "Delprosjektet finnes ikke på denne eiendommen." };
    }
    const delprosjekt = await prisma.delprosjekt.findUnique({ where: { id: input.delprosjektId } });
    if (!delprosjekt || delprosjekt.eiendomId !== input.eiendomId) {
      return { ok: false, feilmelding: "Delprosjektet finnes ikke på denne eiendommen." };
    }
  }

  if (input.betaltAvBrukerId !== undefined) {
    if (!Number.isInteger(input.betaltAvBrukerId)) {
      return { ok: false, feilmelding: "Ugyldig betaler." };
    }
    const betaler = await prisma.adminUser.findUnique({ where: { id: input.betaltAvBrukerId } });
    if (!betaler || betaler.rolle !== "eier") {
      return { ok: false, feilmelding: "Ugyldig betaler." };
    }
  }

  if (!Number.isInteger(input.eiendomId)) {
    return { ok: false, feilmelding: "Fant ikke eiendommen." };
  }
  const eiendom = await prisma.bolig.findUnique({ where: { id: input.eiendomId } });
  if (!eiendom) {
    return { ok: false, feilmelding: "Fant ikke eiendommen." };
  }

  return { ok: true, dato };
}

export async function registrerUtgiftAction(input: UtgiftInput): Promise<HandlingResultat<Utgift>> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  const validert = await validerUtgift(input);
  if (!validert.ok) return validert;

  try {
    const data = await opprettUtgift(prisma, {
      eiendomId: input.eiendomId,
      delprosjektId: input.delprosjektId,
      dato: validert.dato,
      kategori: input.kategori.trim(),
      beskrivelse: input.beskrivelse,
      leverandor: input.leverandor,
      belop: input.belop,
      betaltAvBrukerId: input.betaltAvBrukerId,
    });
    return { ok: true, data };
  } catch (err) {
    console.error("Uventet feil ved registrering av utgift:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function oppdaterUtgiftAction(id: number, input: UtgiftInput): Promise<HandlingResultat<null>> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  const validert = await validerUtgift(input);
  if (!validert.ok) return validert;

  // Utgiften må høre til eiendommen den redigeres fra.
  const eksisterende = Number.isInteger(id) ? await prisma.utgift.findUnique({ where: { id }, select: { eiendomId: true } }) : null;
  if (!eksisterende || eksisterende.eiendomId !== input.eiendomId) {
    return { ok: false, feilmelding: UTGIFT_FEIL };
  }

  try {
    await oppdaterUtgift(prisma, id, {
      delprosjektId: input.delprosjektId ?? null,
      dato: validert.dato,
      kategori: input.kategori.trim(),
      beskrivelse: input.beskrivelse?.trim() || null,
      leverandor: input.leverandor?.trim() || null,
      belop: input.belop,
      betaltAvBrukerId: input.betaltAvBrukerId ?? null,
    });
    return { ok: true, data: null };
  } catch (err) {
    if (err instanceof Error && err.message === UTGIFT_FEIL) {
      return { ok: false, feilmelding: UTGIFT_FEIL };
    }
    console.error("Uventet feil ved oppdatering av utgift:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function slettUtgiftAction(id: number): Promise<HandlingResultat<null>> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  try {
    await slettUtgift(prisma, id);
    return { ok: true, data: null };
  } catch (err) {
    if (err instanceof Error && err.message === UTGIFT_FEIL) {
      return { ok: false, feilmelding: UTGIFT_FEIL };
    }
    console.error("Uventet feil ved sletting av utgift:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}
