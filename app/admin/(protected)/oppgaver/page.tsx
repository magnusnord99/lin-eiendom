import { prisma } from "@/lib/prisma";
import { hentOppgaver, tilOppgaveKort } from "@/lib/oppgave";
import OppgaveSammendrag from "@/components/admin/OppgaveSammendrag";
import OppgaveTavle from "@/components/admin/OppgaveTavle";

export const dynamic = "force-dynamic";

function forste(verdi: string | string[] | undefined): string | undefined {
  return Array.isArray(verdi) ? verdi[0] : verdi;
}

// Alle oppgaver på tvers av hus, som tavle eller liste.
export default async function AlleOppgaverPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sok = await searchParams;

  const [eiendommer, oppgaver, brukere] = await Promise.all([
    prisma.bolig.findMany({
      select: { id: true, tittel: true, delprosjekter: { select: { id: true, navn: true }, orderBy: { id: "asc" } } },
      orderBy: { tittel: "asc" },
    }),
    hentOppgaver(prisma),
    prisma.adminUser.findMany({ select: { id: true, navn: true }, orderBy: { navn: "asc" } }),
  ]);

  // Frister er lagret som UTC-midnatt; "i dag" er Oslo-datoen på samme form.
  const iDagIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());

  return (
    <div>
      <h1 className="text-2xl font-bold text-[var(--foreground)] mb-8">Oppgaver</h1>
      <OppgaveSammendrag oppgaver={oppgaver} iDag={new Date(`${iDagIso}T00:00:00.000Z`)} />
      <OppgaveTavle
        eiendommer={eiendommer}
        brukere={brukere}
        oppgaver={oppgaver.map(tilOppgaveKort)}
        iDag={iDagIso}
        start={{
          hus: forste(sok.hus),
          prosjekt: forste(sok.prosjekt),
          ansvarlig: forste(sok.ansvarlig),
          visning: forste(sok.visning),
        }}
      />
    </div>
  );
}
