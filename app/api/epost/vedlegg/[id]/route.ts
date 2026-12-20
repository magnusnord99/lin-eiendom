import { NextRequest, NextResponse } from "next/server";
import { get } from "@vercel/blob";
import { krevInnloggetSesjon } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hentVedlegg } from "@/lib/innboks/postkasse";
import { contentDisposition } from "@/app/api/dokumenter/[id]/route";

const FEIL = "Fant ikke vedlegget.";
// Bare disse vises rett i nettleseren, og bare når det bes om det. Alt annet lastes ned.
const VISBARE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const bruker = await krevInnloggetSesjon();
  if (!bruker) return NextResponse.json({ error: "Ikke autorisert" }, { status: 401 });

  const { id } = await params;
  const vedleggId = parseInt(id, 10);
  if (!Number.isInteger(vedleggId)) return NextResponse.json({ error: "Ugyldig id." }, { status: 400 });

  const vedlegg = await hentVedlegg(prisma, parseInt(bruker.id, 10), vedleggId);
  if (!vedlegg?.blobPathname) return NextResponse.json({ error: FEIL }, { status: 404 });

  const resultat = await get(vedlegg.blobPathname, { access: "private" });
  if (!resultat) return NextResponse.json({ error: FEIL }, { status: 404 });

  const visning = req.nextUrl.searchParams.get("visning") === "1" && VISBARE.has(vedlegg.mimeType);

  return new NextResponse(resultat.stream, {
    headers: {
      "Content-Type": visning ? vedlegg.mimeType : "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "Content-Disposition": visning ? "inline" : contentDisposition(vedlegg.filnavn),
    },
  });
}
