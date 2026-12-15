import { NextRequest, NextResponse } from "next/server";
import { krevInnloggetSesjon } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { lagreLogo, slettLogo, LOGO_FOR_STOR, LOGO_MAKS_BYTES, LOGO_UGYLDIG_FORMAT } from "@/lib/logo";

export async function POST(req: NextRequest) {
  const bruker = await krevInnloggetSesjon();
  if (!bruker) return NextResponse.json({ error: "Ikke autorisert" }, { status: 401 });

  const formData = await req.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Ingen fil valgt." }, { status: 400 });

  // Størrelsen sjekkes før filinnholdet leses.
  if (file.size > LOGO_MAKS_BYTES) return NextResponse.json({ error: LOGO_FOR_STOR }, { status: 413 });

  try {
    await lagreLogo(prisma, Buffer.from(await file.arrayBuffer()));
  } catch (err) {
    if (err instanceof Error && err.message === LOGO_FOR_STOR) {
      return NextResponse.json({ error: LOGO_FOR_STOR }, { status: 413 });
    }
    if (err instanceof Error && err.message === LOGO_UGYLDIG_FORMAT) {
      return NextResponse.json({ error: LOGO_UGYLDIG_FORMAT }, { status: 400 });
    }
    console.error("Feil ved lagring av logo:", err);
    return NextResponse.json({ error: "Kunne ikke lagre logoen. Prøv igjen." }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE() {
  const bruker = await krevInnloggetSesjon();
  if (!bruker) return NextResponse.json({ error: "Ikke autorisert" }, { status: 401 });

  await slettLogo(prisma);
  return NextResponse.json({ ok: true });
}
