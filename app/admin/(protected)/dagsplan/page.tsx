import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { hentOppgaver, tilOppgaveKort, oppgaveTilstand, gjenstaendeTimer, oppgavePeriode } from "@/lib/oppgave";
import { hentTilgjengelighetForPeriode } from "@/lib/tilgjengelighet";
import { beregnDagsplan, hentDagsplan } from "@/lib/dagsplan";
import { leggTilDager } from "@/lib/kalenderstriper";
import { ankerFraSok, dagensDatoOslo } from "../kalender/kalenderData";
import DagsplanTavle, { type TavleOppgave } from "./DagsplanTavle";

export const dynamic = "force-dynamic";

// Planlegg en dag: hvem som skal jobbe på hvilke oppgaver, og om de skal gjøres
// ferdige. Uten `?dato=` vises morgendagen, som er den man oftest planlegger.
export default async function DagsplanPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const iDag = dagensDatoOslo();
  const dato = typeof params.dato === "string" ? ankerFraSok(params.dato) : leggTilDager(iDag, 1);
  const dag = new Date(`${dato}T00:00:00.000Z`);

  const [oppgaveRader, brukere, tilgRader, planRader] = await Promise.all([
    hentOppgaver(prisma),
    prisma.adminUser.findMany({ orderBy: { navn: "asc" }, select: { id: true, navn: true } }),
    hentTilgjengelighetForPeriode(prisma, dag, dag),
    hentDagsplan(prisma, dag),
  ]);

  const iPlanen = new Set(planRader.map((rad) => rad.oppgaveId));
  // Uferdige oppgaver kan dras inn. Ferdige vises bare hvis de allerede står i planen.
  const kort = oppgaveRader.map(tilOppgaveKort);
  // Det eksterne firma gjør denne dagen. Vises til orientering, og kan ikke dras inn på noen av oss.
  const eksterne = kort
    .filter((o) => {
      if (!o.ekstern) return false;
      const periode = oppgavePeriode(o, dato);
      return periode != null && periode.fra <= dato && periode.til >= dato;
    })
    .map((o) => ({ id: o.id, tittel: o.tittel, firma: o.firma, eiendomId: o.eiendomId, eiendomTittel: o.eiendomTittel }));
  const oppgaver: TavleOppgave[] = kort
    .filter((o) => !o.ekstern && (o.status !== "ferdig" || iPlanen.has(o.id)))
    .map((o) => ({
      id: o.id,
      tittel: o.tittel,
      eiendomId: o.eiendomId,
      eiendomTittel: o.eiendomTittel,
      delprosjektNavn: o.delprosjektNavn,
      ferdig: o.status === "ferdig",
      paagar: o.status === "pagar",
      tilstand: oppgaveTilstand(o, dato),
      estimerteTimer: o.estimerteTimer,
      prosentFerdig: o.prosentFerdig,
      timerIgjen: gjenstaendeTimer(o),
      start: o.start,
      frist: o.frist,
      ansvarlige: o.ansvarlige,
    }));

  const tilg = tilgRader.map((rad) => ({ brukerId: rad.brukerId, dato, status: rad.status, fraKl: rad.fraKl, tilKl: rad.tilKl }));
  const personer = beregnDagsplan(
    planRader,
    new Map(oppgaver.map((o) => [o.id, { estimerteTimer: o.estimerteTimer, prosentFerdig: o.prosentFerdig, ferdig: o.ferdig }])),
    tilg,
    brukere.map((b) => b.id)
  );

  return (
    <div>
      <Link href={`/admin/kalender?dato=${dato}`} className="text-sm text-[var(--primary-text)] hover:underline">
        ← Kalender
      </Link>
      <h1 className="text-2xl font-bold text-[var(--foreground)] mt-1 mb-6">Planlegg dagen</h1>
      <DagsplanTavle
        // Ny dato gir en ny tavle, så filter og åpne menyer ikke henger igjen.
        key={dato}
        dato={dato}
        iDag={iDag}
        oppgaver={oppgaver}
        brukere={brukere}
        personer={personer}
        tilgjengelighet={tilg}
        eksterne={eksterne}
      />
    </div>
  );
}
