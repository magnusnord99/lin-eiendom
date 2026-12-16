import { NextResponse } from "next/server";
import { krevInnloggetSesjon } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { tellUlesteMeldinger } from "@/lib/chat";

// Tallet på merket ved «Chat» i menyen.
export async function GET() {
  const bruker = await krevInnloggetSesjon();
  const brukerId = Number(bruker?.id);
  if (!bruker || !Number.isInteger(brukerId)) return NextResponse.json({ error: "Ikke autorisert" }, { status: 401 });
  return NextResponse.json({ ulest: await tellUlesteMeldinger(prisma, brukerId) });
}
