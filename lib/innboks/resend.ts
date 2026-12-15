import { put } from "@vercel/blob";
import type { Resend } from "resend";
import { finnHeader } from "./tekst";
import type { InnkommendeEpost, LagreVedlegg } from "./mottak";

// Større vedlegg enn dette lagres ikke; de står igjen som «ikke lagret».
export const MAKS_VEDLEGG_BYTES = 40_000_000;

function liste(verdi: unknown): string[] {
  return Array.isArray(verdi) ? verdi.filter((v): v is string => typeof v === "string") : [];
}

// Varselet fra Resend har bare metadata; innhold og topptekster hentes her.
export async function hentInnkommendeEpost(
  resend: Resend,
  varsel: { email_id: string; created_at?: string; received_for?: unknown }
): Promise<InnkommendeEpost> {
  const { data, error } = await resend.emails.receiving.get(varsel.email_id);
  if (error || !data) throw new Error(`Kunne ikke hente e-post ${varsel.email_id}: ${error?.message ?? "tomt svar"}`);

  const tidspunkt = new Date(data.created_at ?? varsel.created_at ?? Date.now());

  return {
    resendId: data.id,
    fra: data.from,
    til: liste(data.to),
    kopi: liste(data.cc),
    blindkopi: liste(data.bcc),
    mottattFor: liste(varsel.received_for),
    svarTil: liste(data.reply_to)[0] ?? null,
    emne: data.subject ?? "",
    tekst: data.text,
    html: data.html,
    messageId: data.message_id ?? finnHeader(data.headers, "message-id"),
    inReplyTo: finnHeader(data.headers, "in-reply-to"),
    referanser: finnHeader(data.headers, "references"),
    autentisering: (data as { authentication?: unknown }).authentication ?? null,
    tidspunkt: Number.isNaN(tidspunkt.getTime()) ? new Date() : tidspunkt,
    vedlegg: (data.attachments ?? []).map((v) => ({
      id: v.id,
      filnavn: v.filename?.trim() || "vedlegg",
      mimeType: v.content_type || "application/octet-stream",
      storrelse: v.size ?? 0,
      contentId: v.content_id?.replace(/^<|>$/g, "") || null,
      innebygd: v.content_disposition === "inline",
    })),
  };
}

function trygtFilnavn(navn: string): string {
  return navn.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80) || "vedlegg";
}

// Laster ned vedlegget fra Resend og legger det i fillageret. Stien er den samme
// hver gang, så en ny leveranse av samme e-post overskriver i stedet for å doble.
export function lagVedleggLagring(resend: Resend): LagreVedlegg {
  return async (epost, vedlegg) => {
    if (vedlegg.storrelse > MAKS_VEDLEGG_BYTES) return null;

    const { data, error } = await resend.emails.receiving.attachments.get({ emailId: epost.resendId, id: vedlegg.id });
    if (error || !data?.download_url) throw new Error(`Fant ikke vedlegg ${vedlegg.id}: ${error?.message ?? "mangler lenke"}`);

    const svar = await fetch(data.download_url);
    if (!svar.ok) throw new Error(`Nedlasting av vedlegg ${vedlegg.id} ga ${svar.status}`);
    const bytes = Buffer.from(await svar.arrayBuffer());
    if (bytes.length > MAKS_VEDLEGG_BYTES) return null;

    const resultat = await put(`epost/${epost.resendId}/${vedlegg.id}-${trygtFilnavn(vedlegg.filnavn)}`, bytes, {
      access: "private",
      contentType: vedlegg.mimeType,
      allowOverwrite: true,
    });
    return resultat.pathname;
  };
}
