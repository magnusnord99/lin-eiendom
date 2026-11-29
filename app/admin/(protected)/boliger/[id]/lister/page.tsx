import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { hentTabellerForEiendom } from "@/lib/tabell";
import EiendomFaner from "@/components/admin/EiendomFaner";
import ListerPanel from "./ListerPanel";

export const dynamic = "force-dynamic";

export default async function ListerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eiendomId = parseInt(id);

  const eiendom = await prisma.bolig.findUnique({ where: { id: eiendomId }, select: { tittel: true } });
  if (!eiendom) notFound();

  const tabeller = await hentTabellerForEiendom(prisma, eiendomId);

  return (
    <div>
      <EiendomFaner eiendomId={eiendomId} tittel={eiendom.tittel} aktiv="lister" />
      <p className="text-sm text-[var(--muted)] mb-6 max-w-3xl">
        Handlelister, sjekklister, prissammenligninger, mål og andre notater for eiendommen. Kolonner med bare tall summeres automatisk.
      </p>
      <ListerPanel
        eiendomId={eiendomId}
        tabeller={tabeller.map((t) => ({
          id: t.id,
          versjon: t.versjon,
          navn: t.navn,
          kolonner: t.kolonner,
          rader: t.rader,
          avkrysning: t.avkrysning,
        }))}
      />
    </div>
  );
}
