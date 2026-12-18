import { NextRequest, NextResponse } from "next/server";
import { issueSignedToken } from "@vercel/blob";
import { handleUploadPresigned, type HandleUploadPresignedBody } from "@vercel/blob/client";
import { krevInnloggetSesjon } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { FILTYPE_FEIL, MAKS_FILSTORRELSE, filtypeFor, lagringsprefiks } from "@/lib/dokument";

// Store filer kan ikke sendes gjennom tjeneren (grensen er 4,5 MB per forespørsel).
// Nettleseren ber derfor om en signert adresse her og laster filen rett opp i
// lagringen. Adressen gjelder bare én sti under boligens mappe, i én time.
export async function POST(req: NextRequest) {
  const bruker = await krevInnloggetSesjon();
  if (!bruker) return NextResponse.json({ error: "Ikke autorisert" }, { status: 401 });

  let body: HandleUploadPresignedBody;
  try {
    body = (await req.json()) as HandleUploadPresignedBody;
  } catch {
    return NextResponse.json({ error: "Ugyldig forespørsel." }, { status: 400 });
  }
  // Bare utstedelse av adresser. Vi bruker ikke tilbakekall når opplastingen er ferdig;
  // nettleseren registrerer filen selv etterpå.
  if (body?.type !== "blob.generate-presigned-url") return NextResponse.json({ error: "Ugyldig forespørsel." }, { status: 400 });

  try {
    const svar = await handleUploadPresigned({
      body,
      request: req,
      getSignedToken: async (pathname, clientPayload) => {
        const eiendomId = Number(clientPayload);
        if (!Number.isInteger(eiendomId) || eiendomId <= 0) throw new Error("Ugyldig eiendomId.");
        const prefiks = lagringsprefiks(eiendomId);
        const navn = pathname.slice(prefiks.length);
        if (!pathname.startsWith(prefiks) || navn === "" || navn.includes("/") || navn.includes("..")) throw new Error("Ugyldig sti.");
        if (filtypeFor(navn) == null) throw new Error(FILTYPE_FEIL);
        if (!(await prisma.bolig.findUnique({ where: { id: eiendomId }, select: { id: true } }))) throw new Error("Fant ikke eiendommen.");

        const token = await issueSignedToken({ pathname, operations: ["put"], maximumSizeInBytes: MAKS_FILSTORRELSE });
        return { token, urlOptions: { maximumSizeInBytes: MAKS_FILSTORRELSE, allowOverwrite: false } };
      },
    });
    return NextResponse.json(svar);
  } catch (err) {
    const melding = err instanceof Error ? err.message : "";
    const kjent = ["Ugyldig eiendomId.", "Ugyldig sti.", FILTYPE_FEIL, "Fant ikke eiendommen."].includes(melding);
    if (!kjent) console.error("Kunne ikke utstede opplastingsadresse:", err);
    return NextResponse.json({ error: kjent ? melding : "Kunne ikke starte opplastingen. Prøv igjen." }, { status: kjent ? 400 : 500 });
  }
}
