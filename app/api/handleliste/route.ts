import { NextRequest, NextResponse } from "next/server";
import { krevInnloggetSesjon } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { erGyldigDato, hentHandleliste, UGYLDIG_DATO } from "@/lib/handleliste";
import { dagensDatoOslo } from "@/app/admin/(protected)/kalender/kalenderData";

// Handlelistesiden spør her med jevne mellomrom for å få med seg andres endringer.
export async function GET(req: NextRequest) {
  const bruker = await krevInnloggetSesjon();
  if (!bruker) return NextResponse.json({ error: "Ikke autorisert" }, { status: 401 });

  const dato = req.nextUrl.searchParams.get("dato");
  if (!erGyldigDato(dato)) return NextResponse.json({ error: UGYLDIG_DATO }, { status: 400 });
  try {
    return NextResponse.json(await hentHandleliste(prisma, dato, dagensDatoOslo()), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("Uventet feil ved henting av handlelisten:", err);
    return NextResponse.json({ error: "Noe gikk galt." }, { status: 500 });
  }
}
