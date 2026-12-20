import { NextRequest, NextResponse } from "next/server";
import { get } from "@vercel/blob";
import { krevInnloggetSesjon } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { DOKUMENT_FEIL, VISBARE_BILDETYPER, hentDokumentForNedlasting } from "@/lib/dokument";
import { LagringFeil, slettDokumentMedFil } from "@/lib/dokumentlagring";

// Bygger en RFC 5987/6266-sikker Content-Disposition-header. Rå header-verdier er
// begrenset til ByteString (Latin-1), så et filnavn med f.eks. en tankestrek eller
// anførselstegn må ikke settes rått i `filename="..."` — det ville kastet når
// Headers/Response bygges. Vi fjerner kontrolltegn helt, lager en ASCII-only
// fallback for `filename=`, og en prosent-kodet UTF-8-variant for `filename*=`.
// `encodeURIComponent` alene er ikke RFC 5987-sikkert (den lar `'`, `(`, `)` og `*`
// stå urørt), så vi legger på en ekstra kodings-runde for de fire tegnene.
export function contentDisposition(navn: string): string {
  // Fjerner kontrolltegn (C0 + DEL) helt, med vilje.
  const utenKontrolltegn = navn.replace(/[\x00-\x1F\x7F]/g, "");
  const asciiVariant = utenKontrolltegn.replace(/[^\x20-\x7E]|["\\]/g, "_");
  const rfc5987Kodet = encodeURIComponent(utenKontrolltegn).replace(
    /['()*]/g,
    (tegn) => "%" + tegn.charCodeAt(0).toString(16).toUpperCase()
  );

  return `attachment; filename="${asciiVariant}"; filename*=UTF-8''${rfc5987Kodet}`;
}

// `?vis=1` viser et bilde i nettleseren i stedet for å laste det ned, og `?mini=1`
// gir det lille forhåndsbildet. Andre filtyper lastes alltid ned som vedlegg.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const bruker = await krevInnloggetSesjon();
  if (!bruker) return NextResponse.json({ error: "Ikke autorisert" }, { status: 401 });

  const { id } = await params;
  const parsedId = parseInt(id, 10);
  if (!Number.isInteger(parsedId)) return NextResponse.json({ error: "Ugyldig id." }, { status: 400 });

  const dokument = await hentDokumentForNedlasting(prisma, parsedId);
  if (!dokument) return NextResponse.json({ error: DOKUMENT_FEIL }, { status: 404 });

  const sok = new URL(req.url).searchParams;
  const mini = sok.get("mini") === "1" && dokument.miniatyrPathname != null;
  const vis = mini || (sok.get("vis") === "1" && VISBARE_BILDETYPER.includes(dokument.mimeType));

  const resultat = await get(mini ? dokument.miniatyrPathname! : dokument.blobPathname, { access: "private" });
  if (!resultat) {
    // DB-raden og Blob-objektet har kommet ut av synk; behandle det som manglende,
    // ikke en ukontrollert feil.
    return NextResponse.json({ error: DOKUMENT_FEIL }, { status: 404 });
  }

  return new NextResponse(resultat.stream, {
    headers: {
      "Content-Type": mini ? "image/jpeg" : dokument.mimeType,
      "X-Content-Type-Options": "nosniff",
      // Et opplastet bilde endrer seg aldri, så nettleseren kan beholde det den har vist.
      "Cache-Control": vis ? "private, max-age=86400, immutable" : "private, no-store",
      "Content-Disposition": vis ? "inline" : contentDisposition(dokument.navn),
    },
  });
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const bruker = await krevInnloggetSesjon();
  if (!bruker) return NextResponse.json({ error: "Ikke autorisert" }, { status: 401 });

  const { id } = await params;
  const parsedId = parseInt(id, 10);
  if (!Number.isInteger(parsedId)) return NextResponse.json({ error: "Ugyldig id." }, { status: 400 });

  try {
    await slettDokumentMedFil(prisma, parsedId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof LagringFeil) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
