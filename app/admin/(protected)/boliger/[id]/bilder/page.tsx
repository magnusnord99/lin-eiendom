import { notFound } from "next/navigation";
import EiendomFaner from "@/components/admin/EiendomFaner";
import { prisma } from "@/lib/prisma";
import { hentBilderForEiendom } from "@/lib/dokument";
import BildePanel from "./BildePanel";

export const dynamic = "force-dynamic";

const datoOslo = new Intl.DateTimeFormat("nb-NO", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Oslo" });

// Bilder som dokumenterer det som er gjort i boligen, sortert på rom og hva de viser.
export default async function BilderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eiendomId = parseInt(id);
  const eiendom = Number.isInteger(eiendomId) ? await prisma.bolig.findUnique({ where: { id: eiendomId }, select: { tittel: true } }) : null;
  if (!eiendom) notFound();

  const bilder = (await hentBilderForEiendom(prisma, eiendomId)).map((b) => ({ ...b, opprettet: datoOslo.format(b.opprettet) }));

  return (
    <div>
      <EiendomFaner eiendomId={eiendomId} tittel={eiendom.tittel} aktiv="bilder" />
      <BildePanel eiendomId={eiendomId} bilder={bilder} />
    </div>
  );
}
