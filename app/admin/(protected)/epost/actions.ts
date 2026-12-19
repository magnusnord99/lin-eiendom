"use server";

import { revalidatePath } from "next/cache";
import { Resend } from "resend";
import { del, get, put } from "@vercel/blob";
import { prisma } from "@/lib/prisma";
import {
  erMappe, flyttTrad, hentVedleggPaaNytt, opprettEgenPostkasse, opprettPostkasse, settUlest,
  POSTKASSE_BRUKER_HAR, POSTKASSE_FEIL, POSTKASSE_OPPTATT, POSTKASSE_RESERVERT, POSTKASSE_UGYLDIG_ADRESSE, TRAD_FEIL, UGYLDIG_MAPPE,
} from "@/lib/innboks/postkasse";
import { lagAvsender, lagVedleggLagring } from "@/lib/innboks/resend";
import { sendNyEpost, Sendefeil, SENDING_IKKE_SATT_OPP } from "@/lib/innboks/sending";
import { erSvartype, sendSvar, type LesVedlegg } from "@/lib/innboks/svar";
import { erEgenVedleggssti, lesNyeVedlegg, tolkNyeVedlegg } from "@/lib/innboks/egneVedlegg";
import { KJENTE_LAGREFEIL, Lagrefeil, lagreVedleggIDokumenter, type KopierFil } from "@/lib/innboks/tilDokumenter";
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

const lesVedlegg: LesVedlegg = async (blobPathname) => {
  const resultat = await get(blobPathname, { access: "private" });
  if (!resultat || resultat.statusCode !== 200) throw new Sendefeil("Et av vedleggene kunne ikke leses. Prøv igjen.");
  return Buffer.from(await new Response(resultat.stream).arrayBuffer());
};

// Starter en ny samtale. `nokkel` lages én gang per skjema, så et dobbeltklikk ikke sender to e-poster.
export async function sendNyEpostAction(input: {
  postkasseId: number;
  til: string;
  kopi: string;
  emne: string;
  tekst: string;
  nokkel: string;
  medSignatur?: boolean;
  vedlegg?: Array<{ sti: string; filnavn: string }>;
}): Promise<({ ok: true } & { tradId: number }) | { ok: false; feilmelding: string }> {
  const apiNokkel = process.env.RESEND_API_KEY;
  if (!apiNokkel) return { ok: false, feilmelding: SENDING_IKKE_SATT_OPP };

  const postkasseId = Number(input?.postkasseId);
  const nokkel = String(input?.nokkel ?? "");
  if (!Number.isInteger(postkasseId)) return { ok: false, feilmelding: POSTKASSE_FEIL };
  if (!/^[a-zA-Z0-9-]{8,64}$/.test(nokkel)) return { ok: false, feilmelding: "Noe gikk galt. Last siden på nytt og prøv igjen." };

  let tradId = 0;
  const resultat = await utfor(async (brukerId) => {
    const vedlegg = await lesNyeVedlegg(tolkNyeVedlegg(input.vedlegg, brukerId), lesVedlegg);
    const sendt = await sendNyEpost(
      prisma,
      brukerId,
      { postkasseId, til: String(input.til ?? ""), kopi: String(input.kopi ?? ""), emne: String(input.emne ?? ""), tekst: String(input.tekst ?? ""), nokkel, medSignatur: input.medSignatur !== false, vedlegg },
      lagAvsender(new Resend(apiNokkel))
    );
    tradId = sendt.tradId;
  });
  return resultat.ok ? { ok: true, tradId } : resultat;
}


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
  vedlegg?: Array<{ sti: string; filnavn: string }>;
  utenVedlegg?: number[];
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
    const vedlegg = await lesNyeVedlegg(tolkNyeVedlegg(input.vedlegg, brukerId), lesVedlegg);
    const utenVedlegg = Array.isArray(input.utenVedlegg) ? input.utenVedlegg.map(Number).filter(Number.isInteger) : [];
    const sendt = await sendSvar(
      prisma,
      brukerId,
      {
        vedlegg, utenVedlegg,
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

// Et vedlegg brukeren la ved, men tok bort igjen før sending. Filer som er sendt, blir liggende.
export async function slettOpplastetVedleggAction(sti: string): Promise<void> {
  const brukerId = await innloggetBrukerId();
  if (brukerId == null || !erEgenVedleggssti(brukerId, sti)) return;
  if ((await prisma.epostVedlegg.count({ where: { blobPathname: sti } })) > 0) return;
  try {
    await del(sti);
  } catch (err) {
    console.error("Kunne ikke slette opplastet vedlegg:", err);
  }
}

const kopierFil: KopierFil = async (fra, til, mimeType) => {
  const kilde = await get(fra, { access: "private" });
  if (!kilde || kilde.statusCode !== 200) throw new Lagrefeil("Filen kunne ikke leses. Prøv igjen.");
  const innhold = Buffer.from(await new Response(kilde.stream).arrayBuffer());
  await put(til, innhold, { access: "private", contentType: mimeType, allowOverwrite: false });
  return innhold.length;
};

// Legger vedlegg fra en e-post inn i en boligs dokumenter eller bilder.
export async function lagreVedleggIDokumenterAction(input: {
  vedleggIder: number[];
  eiendomId: number;
  som: "dokument" | "bilde";
  kategori?: string;
  mappe?: string;
  rom?: string;
  temaer?: string[];
}): Promise<{ ok: true; antall: number } | { ok: false; feilmelding: string }> {
  const brukerId = await innloggetBrukerId();
  if (brukerId == null) throw new Error("Ikke autorisert.");
  const apiNokkel = process.env.RESEND_API_KEY;
  const hentPaaNytt = apiNokkel ? (id: number) => hentVedleggPaaNytt(prisma, brukerId, id, lagVedleggLagring(new Resend(apiNokkel))) : null;

  try {
    const resultat = await lagreVedleggIDokumenter(
      prisma,
      brukerId,
      {
        vedleggIder: Array.isArray(input?.vedleggIder) ? input.vedleggIder.map(Number) : [],
        eiendomId: Number(input?.eiendomId),
        som: input?.som === "bilde" ? "bilde" : "dokument",
        kategori: input?.kategori,
        mappe: input?.mappe,
        rom: input?.rom,
        temaer: input?.temaer,
      },
      kopierFil,
      hentPaaNytt
    );
    revalidatePath(`/admin/boliger/${Number(input.eiendomId)}`, "layout");
    revalidatePath("/admin/epost", "layout");
    return { ok: true, antall: resultat.length };
  } catch (err) {
    if (err instanceof Lagrefeil) return { ok: false, feilmelding: err.message };
    if (err instanceof Error && KJENTE_LAGREFEIL.includes(err.message)) return { ok: false, feilmelding: err.message };
    console.error("Kunne ikke lagre vedlegg i dokumenter:", err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}
