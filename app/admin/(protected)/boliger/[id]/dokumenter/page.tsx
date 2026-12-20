import { notFound } from "next/navigation";
import EiendomFaner from "@/components/admin/EiendomFaner";
import { prisma } from "@/lib/prisma";
import { hentDokumenterForEiendom } from "@/lib/dokument";
import { hentMapper } from "@/lib/dokumentmappe";
import DokumentPanel from "./DokumentPanel";

export const dynamic = "force-dynamic";

// `Dokument.opprettet` is a real DateTime (unlike the plain user-entered `dato`
// fields on sibling pages, which are midnight-UTC and safe to truncate with
// `.toISOString().slice(0, 10)`). Truncating a timestamp's ISO string would show
// the UTC calendar date, which can be a day behind the Europe/Oslo calendar date
// for anything uploaded late evening Oslo time — so this converts via the Oslo
// timezone first, same technique as `dagensDatoOslo()` in the sibling panels.
function datoOsloISO(dato: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(dato);
}

export default async function DokumenterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eiendomId = parseInt(id);

  const eiendom = await prisma.bolig.findUnique({
    where: { id: eiendomId },
    include: { delprosjekter: { orderBy: { opprettet: "desc" } } },
  });

  if (!eiendom) notFound();

  const [dokumentRader, mapper] = await Promise.all([hentDokumenterForEiendom(prisma, eiendomId), hentMapper(prisma, eiendomId)]);
  const dokumenter = dokumentRader.map((d) => ({
    id: d.id,
    kategori: d.kategori,
    navn: d.navn,
    mimeType: d.mimeType,
    storrelse: d.storrelse,
    opprettet: datoOsloISO(d.opprettet),
    mappe: d.mappe,
    harMiniatyr: d.harMiniatyr,
    delprosjektId: d.delprosjektId,
    delprosjektNavn: d.delprosjektNavn,
    opplastetAvNavn: d.opplastetAvNavn,
  }));

  return (
    <div>
      <EiendomFaner eiendomId={eiendomId} tittel={eiendom.tittel} aktiv="dokumenter" />

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-4 sm:p-6">
        <DokumentPanel
          eiendomId={eiendomId}
          delprosjekter={eiendom.delprosjekter.map((d) => ({ id: d.id, navn: d.navn }))}
          dokumenter={dokumenter}
          mapper={mapper}
        />
      </div>
    </div>
  );
}
