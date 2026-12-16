import { NextRequest, NextResponse } from "next/server";
import { krevInnloggetSesjon } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hentMeldinger, merkLest, MELDINGER_PER_SIDE, SAMTALE_FEIL } from "@/lib/chat";

function heltall(verdi: string | null): number | undefined {
  if (verdi == null) return undefined;
  const tall = Number(verdi);
  return Number.isInteger(tall) && tall >= 0 ? tall : undefined;
}

// Chatvinduet spør her med jevne mellomrom. `?etter=<id>` gir meldinger som er kommet
// siden, og merker dem som lest fordi brukeren har samtalen åpen. `?for=<id>` gir
// siden med eldre meldinger.
export async function GET(req: NextRequest, { params }: { params: Promise<{ samtaleId: string }> }) {
  const bruker = await krevInnloggetSesjon();
  const brukerId = Number(bruker?.id);
  if (!bruker || !Number.isInteger(brukerId)) return NextResponse.json({ error: "Ikke autorisert" }, { status: 401 });

  const { samtaleId: raaId } = await params;
  const samtaleId = Number(raaId);
  const forId = heltall(req.nextUrl.searchParams.get("for"));
  const etterId = heltall(req.nextUrl.searchParams.get("etter"));

  try {
    if (forId != null) {
      const meldinger = await hentMeldinger(prisma, samtaleId, brukerId, { forId });
      return NextResponse.json({ meldinger, harEldre: meldinger.length === MELDINGER_PER_SIDE });
    }
    const meldinger = await hentMeldinger(prisma, samtaleId, brukerId, { etterId: etterId ?? 0, antall: 200 });
    if (meldinger.length > 0) await merkLest(prisma, samtaleId, brukerId);
    return NextResponse.json({ meldinger });
  } catch (err) {
    if (err instanceof Error && err.message === SAMTALE_FEIL) return NextResponse.json({ error: SAMTALE_FEIL }, { status: 404 });
    console.error("Uventet feil ved henting av meldinger:", err);
    return NextResponse.json({ error: "Noe gikk galt." }, { status: 500 });
  }
}
