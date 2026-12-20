import { NextRequest, NextResponse } from "next/server";
import { issueSignedToken } from "@vercel/blob";
import { handleUploadPresigned, type HandleUploadPresignedBody } from "@vercel/blob/client";
import { krevInnloggetSesjon } from "@/lib/auth";
import { FARLIG_FILTYPE, MAKS_VEDLEGG_TOTALT, erBlokkertFiltype, erEgenVedleggssti } from "@/lib/innboks/vedleggsregler";

// Vedlegg man legger ved en e-post lastes rett fra nettleseren til lagringen, så store
// filer ikke stopper på grensen for forespørsler (4,5 MB). Adressen gjelder bare én
// fil under brukerens egen mappe.
export async function POST(req: NextRequest) {
  const bruker = await krevInnloggetSesjon();
  if (!bruker) return NextResponse.json({ error: "Ikke autorisert" }, { status: 401 });
  const brukerId = parseInt(bruker.id, 10);

  let body: HandleUploadPresignedBody;
  try {
    body = (await req.json()) as HandleUploadPresignedBody;
  } catch {
    return NextResponse.json({ error: "Ugyldig forespørsel." }, { status: 400 });
  }
  if (body?.type !== "blob.generate-presigned-url") return NextResponse.json({ error: "Ugyldig forespørsel." }, { status: 400 });

  try {
    const svar = await handleUploadPresigned({
      body,
      request: req,
      getSignedToken: async (pathname) => {
        if (!erEgenVedleggssti(brukerId, pathname)) throw new Error("Ugyldig sti.");
        if (erBlokkertFiltype(pathname)) throw new Error(FARLIG_FILTYPE);
        const token = await issueSignedToken({ pathname, operations: ["put"], maximumSizeInBytes: MAKS_VEDLEGG_TOTALT });
        return { token, urlOptions: { maximumSizeInBytes: MAKS_VEDLEGG_TOTALT, allowOverwrite: false } };
      },
    });
    return NextResponse.json(svar);
  } catch (err) {
    const melding = err instanceof Error ? err.message : "";
    const kjent = ["Ugyldig sti.", FARLIG_FILTYPE].includes(melding);
    if (!kjent) console.error("Kunne ikke utstede adresse for vedlegg:", err);
    return NextResponse.json({ error: kjent ? melding : "Kunne ikke laste opp vedlegget. Prøv igjen." }, { status: kjent ? 400 : 500 });
  }
}
