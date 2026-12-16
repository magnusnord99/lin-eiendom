import { notFound } from "next/navigation";
import EiendomFaner from "@/components/admin/EiendomFaner";
import { prisma } from "@/lib/prisma";
import BoligSkjema from "@/components/admin/BoligSkjema";

export const dynamic = "force-dynamic";

export default async function RedigerBoligPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const bolig = await prisma.bolig.findUnique({ where: { id: parseInt(id) } });

  if (!bolig) notFound();

  let bilder: string[] = [];
  try { bilder = JSON.parse(bolig.bilder); } catch {}

  return (
    <div>
      <EiendomFaner eiendomId={bolig.id} tittel={bolig.tittel} aktiv="detaljer" />
      <BoligSkjema
        initial={{
          id: bolig.id,
          tittel: bolig.tittel,
          adresse: bolig.adresse,
          by: bolig.by,
          pris: bolig.pris?.toString() ?? "",
          type: bolig.type,
          storrelse: bolig.storrelse?.toString() ?? "",
          rom: bolig.rom?.toString() ?? "",
          bad: bolig.bad?.toString() ?? "",
          beskrivelse: bolig.beskrivelse,
          bilder,
          lat: bolig.lat?.toString() ?? "",
          lng: bolig.lng?.toString() ?? "",
          status: bolig.status,
          kjopesum: bolig.kjopesum?.toString() ?? "",
          salgssum: bolig.salgssum?.toString() ?? "",
          kjopsomkostninger: bolig.kjopsomkostninger?.toString() ?? "",
          salgskostnad: bolig.salgskostnad?.toString() ?? "",
          salgsdato: bolig.salgsdato?.toISOString().slice(0, 10) ?? "",
          estimertVerdiEtterOppussing: bolig.estimertVerdiEtterOppussing?.toString() ?? "",
          budsjettRamme: bolig.budsjettRamme?.toString() ?? "",
          estimerteTimer: bolig.estimerteTimer?.toString() ?? "",
          prosjektStart: bolig.prosjektStart?.toISOString().slice(0, 10) ?? "",
          planlagtFerdig: bolig.planlagtFerdig?.toISOString().slice(0, 10) ?? "",
        }}
      />
    </div>
  );
}
