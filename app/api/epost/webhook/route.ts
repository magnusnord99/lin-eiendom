import { NextResponse } from "next/server";
import { Resend } from "resend";
import { prisma } from "@/lib/prisma";
import { mottaEpost } from "@/lib/innboks/mottak";
import { hentInnkommendeEpost, lagAvsender, lagVedleggLagring } from "@/lib/innboks/resend";
import { fyllInnMessageIder } from "@/lib/innboks/sending";

// Nedlasting og lagring av store vedlegg kan ta tid.
export const maxDuration = 300;

// Resend kaller denne for hver e-post som kommer inn. Kallet er signert; uten
// gyldig signatur gjøres ingenting.
export async function POST(req: Request) {
  const apiNokkel = process.env.RESEND_API_KEY;
  const hemmelighet = process.env.RESEND_WEBHOOK_SECRET;
  if (!apiNokkel || !hemmelighet) {
    console.error("E-postmottak er ikke satt opp: RESEND_API_KEY eller RESEND_WEBHOOK_SECRET mangler.");
    return NextResponse.json({ error: "E-postmottak er ikke satt opp." }, { status: 503 });
  }

  const resend = new Resend(apiNokkel);
  // Signaturen gjelder den rå teksten, så den må ikke tolkes og skrives ut på nytt.
  const payload = await req.text();

  let hendelse;
  try {
    hendelse = resend.webhooks.verify({
      payload,
      headers: {
        id: req.headers.get("svix-id") ?? "",
        timestamp: req.headers.get("svix-timestamp") ?? "",
        signature: req.headers.get("svix-signature") ?? "",
      },
      webhookSecret: hemmelighet,
    });
  } catch {
    return NextResponse.json({ error: "Ugyldig signatur." }, { status: 401 });
  }

  if (hendelse.type !== "email.received") return NextResponse.json({ ok: true, hoppetOver: true });

  try {
    const epost = await hentInnkommendeEpost(resend, hendelse.data);
    // Et svar kobles til samtalen via Message-ID-en til e-posten vi sendte.
    if (epost.inReplyTo || epost.referanser) {
      await fyllInnMessageIder(prisma, lagAvsender(resend).hentMessageId).catch((err) =>
        console.error("Kunne ikke hente Message-ID for sendte e-poster:", err)
      );
    }
    const { lagret } = await mottaEpost(prisma, epost, lagVedleggLagring(resend));
    return NextResponse.json({ ok: true, lagret });
  } catch (err) {
    // 500 får Resend til å prøve igjen senere; mottaket tåler gjentak.
    console.error("Feil ved mottak av e-post:", err);
    return NextResponse.json({ error: "Kunne ikke ta imot e-posten." }, { status: 500 });
  }
}
