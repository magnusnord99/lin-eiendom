import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { hentOppgaverForEiendom, summerGjenstaaendePer } from "@/lib/oppgave";
import { formatHeleKr } from "@/lib/penger";
import EiendomFaner from "@/components/admin/EiendomFaner";
import OppgavePanel from "./OppgavePanel";

export const dynamic = "force-dynamic";

const timerFormat = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 });

export default async function OppgaverPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eiendomId = parseInt(id);

  const eiendom = await prisma.bolig.findUnique({
    where: { id: eiendomId },
    select: { tittel: true, delprosjekter: { select: { id: true, navn: true }, orderBy: { id: "asc" } } },
  });
  if (!eiendom) notFound();

  const [oppgaver, brukere] = await Promise.all([
    hentOppgaverForEiendom(prisma, eiendomId),
    prisma.adminUser.findMany({ select: { id: true, navn: true }, orderBy: { navn: "asc" } }),
  ]);

  // Frister er lagret som UTC-midnatt; "i dag" er Oslo-datoen på samme form.
  const iDagIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());
  const sum = summerGjenstaaendePer(oppgaver, new Date(`${iDagIso}T00:00:00.000Z`));

  return (
    <div>
      <EiendomFaner eiendomId={eiendomId} tittel={eiendom.tittel} aktiv="oppgaver" />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {[
          { label: "Gjenstående oppgaver", verdi: String(sum.antall) },
          { label: "Forfalt", verdi: String(sum.forfalt), varsel: sum.forfalt > 0 },
          { label: "Estimerte timer igjen", verdi: `${timerFormat.format(sum.timer)} t` },
          { label: "Estimert kostnad igjen", verdi: formatHeleKr(sum.kostnad) },
        ].map((tall) => (
          <div key={tall.label} className="bg-white rounded-xl border border-[var(--border)] p-5">
            <p className="text-xs text-[var(--muted)] mb-1">{tall.label}</p>
            <p className={`text-xl font-bold tabular-nums ${tall.varsel ? "text-red-600" : "text-[var(--foreground)]"}`}>{tall.verdi}</p>
          </div>
        ))}
      </div>

      <OppgavePanel
        eiendomId={eiendomId}
        iDag={iDagIso}
        delprosjekter={eiendom.delprosjekter}
        brukere={brukere}
        oppgaver={oppgaver.map((o) => ({
          id: o.id,
          tittel: o.tittel,
          beskrivelse: o.beskrivelse,
          delprosjektId: o.delprosjektId,
          delprosjektNavn: o.delprosjektNavn,
          ansvarlige: o.ansvarlige,
          estimerteTimer: o.estimerteTimer,
          estimertKostnad: o.estimertKostnad,
          frist: o.frist?.toISOString().slice(0, 10) ?? null,
          status: o.status,
        }))}
      />
    </div>
  );
}
