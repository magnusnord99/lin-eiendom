import { NextRequest, NextResponse } from "next/server";
import { krevInnloggetSesjon } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { LagringFeil, registrerOpplastetFil } from "@/lib/dokumentlagring";

// Registrerer en fil som nettleseren har lastet rett opp i lagringen.
export async function POST(req: NextRequest) {
  const bruker = await krevInnloggetSesjon();
  if (!bruker) return NextResponse.json({ error: "Ikke autorisert" }, { status: 401 });

  let raa: Record<string, unknown>;
  try {
    raa = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Ugyldig forespørsel." }, { status: 400 });
  }

  try {
    return NextResponse.json(await registrerOpplastetFil(prisma, parseInt(bruker.id, 10), raa), { status: 201 });
  } catch (err) {
    if (err instanceof LagringFeil) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
