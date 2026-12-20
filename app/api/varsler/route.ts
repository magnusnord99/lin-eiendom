import { NextRequest, NextResponse } from "next/server";
import { krevInnloggetSesjon } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hentVarsler, merkVarslerLest, tellUlesteVarsler } from "@/lib/varsler";

async function brukerId(): Promise<number | null> {
  const bruker = await krevInnloggetSesjon();
  const id = Number(bruker?.id);
  return bruker && Number.isInteger(id) ? id : null;
}

// Bjella i menyen spør her. `?liste=1` tar med selve varslene, ellers bare tallet.
export async function GET(req: NextRequest) {
  const id = await brukerId();
  if (id == null) return NextResponse.json({ error: "Ikke autorisert" }, { status: 401 });
  const medListe = req.nextUrl.searchParams.get("liste") === "1";
  const [ulest, varsler] = await Promise.all([tellUlesteVarsler(prisma, id), medListe ? hentVarsler(prisma, id) : Promise.resolve(undefined)]);
  return NextResponse.json({ ulest, ...(varsler ? { varsler } : {}) });
}

// Merker ett varsel ({ id }) eller alle ({}) som lest.
export async function POST(req: NextRequest) {
  const id = await brukerId();
  if (id == null) return NextResponse.json({ error: "Ikke autorisert" }, { status: 401 });
  const body: unknown = await req.json().catch(() => ({}));
  const varselId = (body as { id?: unknown })?.id;
  if (varselId !== undefined && !(Number.isInteger(varselId) && (varselId as number) > 0)) {
    return NextResponse.json({ error: "Ugyldig varsel" }, { status: 400 });
  }
  await merkVarslerLest(prisma, id, varselId as number | undefined);
  return NextResponse.json({ ulest: await tellUlesteVarsler(prisma, id) });
}
