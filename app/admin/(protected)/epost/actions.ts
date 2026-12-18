"use server";

import { revalidatePath } from "next/cache";
import { Resend } from "resend";
import { get } from "@vercel/blob";
import { prisma } from "@/lib/prisma";
import {
  erMappe, flyttTrad, hentVedleggPaaNytt, opprettEgenPostkasse, opprettPostkasse, settUlest,
  POSTKASSE_BRUKER_HAR, POSTKASSE_FEIL, POSTKASSE_OPPTATT, POSTKASSE_RESERVERT, POSTKASSE_UGYLDIG_ADRESSE, TRAD_FEIL, UGYLDIG_MAPPE,
} from "@/lib/innboks/postkasse";
import { lagAvsender, lagVedleggLagring } from "@/lib/innboks/resend";
import { sendNyEpost, Sendefeil, SENDING_IKKE_SATT_OPP } from "@/lib/innboks/sending";
import { erSvartype, sendSvar, type LesVedlegg } from "@/lib/innboks/svar";
import { innloggetBrukerId } from "./felles";

export type Resultat = { ok: true } | { ok: false; feilmelding: string };

const KJENTE_FEIL = [POSTKASSE_RESERVERT, POSTKASSE_BRUKER_HAR, POSTKASSE_FEIL, POSTKASSE_OPPTATT, POSTKASSE_UGYLDIG_ADRESSE, TRAD_FEIL, UGYLDIG_MAPPE];

async function utfor(handling: (brukerId: number) => Promise<void>): Promise<Resultat> {
  const brukerId = await innloggetBrukerId();
  if (brukerId == null) throw new Error("Ikke autorisert.");

  try {
    await handling(brukerId);
    revalidatePath("/admin", "layout");
    return { ok: true };
  } catch (err) {
    if (err instanceof Sendefeil) return { ok: false, feilmelding: err.message };
    if (err instanceof Error && KJENTE_FEIL.includes(err.message)) return { ok: false, feilmelding: err.message };
    console.error("Uventet feil i e-post:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

export async function flyttTradAction(tradId: number, mappe: string): Promise<Resultat> {
  if (!erMappe(mappe)) return { ok: false, feilmelding: UGYLDIG_MAPPE };
  return utfor((brukerId) => flyttTrad(prisma, brukerId, tradId, mappe));
}

export async function settUlestAction(tradId: number, ulest: boolean): Promise<Resultat> {
  return utfor((brukerId) => settUlest(prisma, brukerId, tradId, ulest === true));
}

export async function opprettPostkasseAction(input: {
  adresse: string;
  navn: string;
  brukerId: number | null;
}): Promise<Resultat> {
  const brukerId = input.brukerId == null ? null : Number(input.brukerId);
  if (brukerId != null && !Number.isInteger(brukerId)) return { ok: false, feilmelding: POSTKASSE_FEIL };
  return utfor(() => opprettPostkasse(prisma, { adresse: String(input.adresse), navn: String(input.navn), brukerId }));
}

// Postkassen opprettes alltid for den som er logget inn, aldri for en id fra klienten.
export async function opprettEgenPostkasseAction(adresse: string): Promise<Resultat> {
  return utfor((brukerId) => opprettEgenPostkasse(prisma, brukerId, String(adresse)));
}

export async function hentVedleggPaaNyttAction(vedleggId: number): Promise<Resultat> {
  const apiNokkel = process.env.RESEND_API_KEY;
  if (!apiNokkel) return { ok: false, feilmelding: "E-posttjenesten er ikke satt opp." };

  let hentet = false;
  const resultat = await utfor(async (brukerId) => {
    hentet = await hentVedleggPaaNytt(prisma, brukerId, vedleggId, lagVedleggLagring(new Resend(apiNokkel)));
  });
  if (resultat.ok && !hentet) return { ok: false, feilmelding: "Vedlegget kunne ikke hentes." };
  return resultat;
}

// Starter en ny samtale. `nokkel` lages én gang per skjema, så et dobbeltklikk ikke sender to e-poster.
export async function sendNyEpostAction(input: {
  postkasseId: number;
  til: string;
  kopi: string;
  emne: string;
  tekst: string;
  nokkel: string;
  medSignatur?: boolean;
}): Promise<({ ok: true } & { tradId: number }) | { ok: false; feilmelding: string }> {
  const apiNokkel = process.env.RESEND_API_KEY;
  if (!apiNokkel) return { ok: false, feilmelding: SENDING_IKKE_SATT_OPP };

  const postkasseId = Number(input?.postkasseId);
  const nokkel = String(input?.nokkel ?? "");
  if (!Number.isInteger(postkasseId)) return { ok: false, feilmelding: POSTKASSE_FEIL };
  if (!/^[a-zA-Z0-9-]{8,64}$/.test(nokkel)) return { ok: false, feilmelding: "Noe gikk galt. Last siden på nytt og prøv igjen." };

  let tradId = 0;
  const resultat = await utfor(async (brukerId) => {
    const sendt = await sendNyEpost(
      prisma,
      brukerId,
      { postkasseId, til: String(input.til ?? ""), kopi: String(input.kopi ?? ""), emne: String(input.emne ?? ""), tekst: String(input.tekst ?? ""), nokkel, medSignatur: input.medSignatur !== false },
      lagAvsender(new Resend(apiNokkel))
    );
    tradId = sendt.tradId;
  });
  return resultat.ok ? { ok: true, tradId } : resultat;
}

const lesVedlegg: LesVedlegg = async (blobPathname) => {
  const resultat = await get(blobPathname, { access: "private" });
  if (!resultat || resultat.statusCode !== 200) throw new Sendefeil("Et av vedleggene kunne ikke leses. Prøv igjen.");
  return Buffer.from(await new Response(resultat.stream).arrayBuffer());
};

// Svar, svar alle eller videresend. Hvilken e-post det gjelder, sjekkes mot tilgangen på serveren.
export async function sendSvarAction(input: {
  epostId: number;
  type: string;
  til: string;
  kopi: string;
  emne: string;
  tekst: string;
  nokkel: string;
  medSignatur: boolean;
  medOriginal: boolean;
}): Promise<({ ok: true } & { tradId: number }) | { ok: false; feilmelding: string }> {
  const apiNokkel = process.env.RESEND_API_KEY;
  if (!apiNokkel) return { ok: false, feilmelding: SENDING_IKKE_SATT_OPP };

  const epostId = Number(input?.epostId);
  const nokkel = String(input?.nokkel ?? "");
  if (!Number.isInteger(epostId) || !erSvartype(input?.type)) return { ok: false, feilmelding: TRAD_FEIL };
  if (!/^[a-zA-Z0-9-]{8,64}$/.test(nokkel)) return { ok: false, feilmelding: "Noe gikk galt. Last siden på nytt og prøv igjen." };
  const type = input.type;

  let tradId = 0;
  const resultat = await utfor(async (brukerId) => {
    const sendt = await sendSvar(
      prisma,
      brukerId,
      {
        epostId, type, nokkel, til: String(input.til ?? ""), kopi: String(input.kopi ?? ""), emne: String(input.emne ?? ""),
        tekst: String(input.tekst ?? ""), medSignatur: input.medSignatur !== false, medOriginal: input.medOriginal !== false,
      },
      lagAvsender(new Resend(apiNokkel)),
      lesVedlegg
    );
    tradId = sendt.tradId;
  });
  return resultat.ok ? { ok: true, tradId } : resultat;
}
