import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { hentKandidat, lesBilder, manglendeKostnadsfelt, KOSTNADSFELT_NAVN } from "@/lib/kandidat/kandidat";
import { hentKalkyleStandard } from "@/lib/innstilling";
import { hentPakker } from "@/lib/oppussingspakke";
import KandidatPanel, { KandidatNotat, SlettKandidat } from "./KandidatPanel";
import ScenarioTabell from "./ScenarioTabell";

export const dynamic = "force-dynamic";

export default async function KandidatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const kandidatId = Number(id);
  if (!Number.isInteger(kandidatId)) notFound();

  const [data, pakker, standard] = await Promise.all([
    hentKandidat(prisma, kandidatId),
    hentPakker(prisma, { kunAktive: true }),
    hentKalkyleStandard(prisma),
  ]);
  if (!data) notFound();
  const { kandidat, feltkilder, grunnlag, scenarier } = data;
  const eiendomFinnes =
    kandidat.eiendomId != null && (await prisma.bolig.findUnique({ where: { id: kandidat.eiendomId }, select: { id: true } })) != null;

  return (
    <div className="space-y-6">
      <Link href="/admin/kandidater" className="text-sm text-[var(--primary-text)] hover:underline">
        ← Alle kandidater
      </Link>

      <KandidatPanel kandidat={kandidat} feltkilder={feltkilder} standard={standard} grunnlag={grunnlag} bilder={lesBilder(kandidat)} scenarier={scenarier} eiendomFinnes={eiendomFinnes} />

      <ScenarioTabell kandidatId={kandidat.id} braI={kandidat.braI} harFellesgjeld={(kandidat.fellesgjeld ?? 0) > 0}
        mangler={manglendeKostnadsfelt(kandidat).map((felt) => KOSTNADSFELT_NAVN[felt])} scenarier={scenarier} pakker={pakker} />

      <KandidatNotat id={kandidat.id} notat={kandidat.notat} />

      <p className="text-xs text-[var(--muted)] max-w-3xl">
        Standardverdiene (rente, belåningsgrad, løpetid, leie per m², salgskostnader, skatt, ledighet og vedlikehold)
        endres under{" "}
        <Link href="/admin/innstillinger" className="text-[var(--primary-text)] hover:underline">Innstillinger</Link>, sammen med
        priskatalogen for oppussingspakkene. Kontantstrøm er etter renter og avdrag; yield regnes av totalinvesteringen.
      </p>

      <SlettKandidat id={kandidat.id} adresse={kandidat.adresse} />
    </div>
  );
}
